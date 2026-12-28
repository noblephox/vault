import Link from "next/link"
import { FileQuestionIcon } from "lucide-react"

import { EmptyState } from "@/components/kit/states"
import { Button } from "@/components/ui/button"

export default function VaultNotFound() {
  return (
    <EmptyState
      icon={FileQuestionIcon}
      title="Page not found"
      description="The vault page you requested does not exist."
      action={
        <Button render={<Link href="/credentials" />} nativeButton={false}>
          Back to credentials
        </Button>
      }
    />
  )
}
