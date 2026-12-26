//! Serves the router over HTTP. `axum::serve` has no time limit for request headers, and
//! waits for ever for a client that sent half a request before it stops.

use std::pin::pin;
use std::time::Duration;

use axum::Router;
use axum::serve::Listener;
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::server::graceful::GracefulShutdown;
use hyper_util::service::TowerToHyperService;
use tokio::net::TcpListener;

/// How long a client may take to send its next request's headers. Longer than the web app
/// keeps an unused connection (4 s), so that it never sends into one that closes just then.
const HEADER_TIMEOUT: Duration = Duration::from_secs(10);

/// How long requests may go on after the signal to stop. With `CHECKPOINT_LIMIT` in main.rs
/// it stays below the 10 s after which Docker kills a container.
const STOP_LIMIT: Duration = Duration::from_secs(5);

/// Answers requests until `stop`, then lets the ones under way finish.
pub async fn serve(mut listener: TcpListener, app: Router, stop: impl Future<Output = ()>) {
    let mut http = http1::Builder::new();
    http.timer(TokioTimer::new())
        .header_read_timeout(HEADER_TIMEOUT);
    let connections = GracefulShutdown::new();
    let mut stop = pin!(stop);
    loop {
        let (stream, _) = tokio::select! {
            accepted = Listener::accept(&mut listener) => accepted,
            () = &mut stop => break,
        };
        let service = TowerToHyperService::new(app.clone());
        let connection = connections.watch(http.serve_connection(TokioIo::new(stream), service));
        tokio::spawn(async move {
            if let Err(e) = connection.await {
                tracing::debug!(error = %e, "connection ended early");
            }
        });
    }
    drop(listener);
    if tokio::time::timeout(STOP_LIMIT, connections.shutdown())
        .await
        .is_err()
    {
        tracing::warn!("some requests did not finish in time; stopping without them");
    }
}

#[cfg(test)]
mod tests {
    use axum::body::Bytes;
    use axum::routing::post;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;
    use tokio::sync::oneshot;
    use tokio::task::JoinHandle;
    use tokio::time::Instant;

    use super::*;

    const HALF_A_HEADER: &str = "POST / HTTP/1.1\r\nHost: x\r\nContent-Le";
    const HALF_A_BODY: &str = "POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 9\r\n\r\nhalf";

    async fn start() -> (TcpStream, oneshot::Sender<()>, JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = TcpStream::connect(listener.local_addr().unwrap());
        let app = Router::new().route("/", post(|body: Bytes| async { body }));
        let (stop, stopped) = oneshot::channel::<()>();
        let server = tokio::spawn(serve(listener, app, async { drop(stopped.await) }));
        (client.await.unwrap(), stop, server)
    }

    // The clock is paused: it jumps ahead whenever everything waits.
    #[tokio::test(start_paused = true)]
    async fn half_a_header_does_not_keep_its_connection() {
        let (mut client, _stop, _server) = start().await;
        client.write_all(HALF_A_HEADER.as_bytes()).await.unwrap();
        let begin = Instant::now();
        let _ = client.read_to_end(&mut Vec::new()).await;
        assert!(begin.elapsed() < Duration::from_secs(15));
    }

    #[tokio::test(start_paused = true)]
    async fn a_stop_does_not_wait_for_a_client_that_went_silent() {
        for sent in ["", HALF_A_HEADER, HALF_A_BODY] {
            let (mut client, stop, server) = start().await;
            client.write_all(sent.as_bytes()).await.unwrap();
            tokio::time::sleep(Duration::from_millis(100)).await;
            stop.send(()).unwrap();
            let begin = Instant::now();
            server.await.unwrap();
            // Docker kills after 10 s, and the WAL file is still to be emptied.
            assert!(begin.elapsed() < Duration::from_secs(6));
        }
    }

    #[tokio::test]
    async fn a_request_under_way_finishes_during_a_stop() {
        let (mut client, stop, server) = start().await;
        client.write_all(HALF_A_BODY.as_bytes()).await.unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        stop.send(()).unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(!server.is_finished());
        client.write_all(b" done").await.unwrap();
        let mut answer = String::new();
        client.read_to_string(&mut answer).await.unwrap();
        assert!(answer.ends_with("half done"), "{answer}");
        server.await.unwrap();
    }
}
