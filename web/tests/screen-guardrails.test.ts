import { ESLint } from "eslint"
import { beforeAll, describe, expect, it } from "vitest"

const SCREEN_PATH = "app/(app)/_components/guardrail-fixture.tsx"

describe("ESLint screen guardrails", () => {
  let eslint: ESLint

  beforeAll(async () => {
    eslint = new ESLint({ cwd: process.cwd() })
    // The first run loads the config and every plugin; no test should pay for it.
    await eslint.lintText("", { filePath: "app/warm-up.tsx" })
  }, 60_000)

  async function lint(code: string, filePath = SCREEN_PATH) {
    const [result] = await eslint.lintText(code, { filePath })
    return result.messages
  }

  it("forbids importing PageFrame in screen files", async () => {
    const messages = await lint(
      `import { PageFrame } from "@/components/kit/page-frame"\nexport function Screen() {\n  return <PageFrame><div>Hello</div></PageFrame>\n}\n`
    )
    const restricted = messages.filter(
      (m) => m.ruleId === "no-restricted-imports"
    )
    expect(restricted).toHaveLength(1)
    expect(restricted[0]?.message).toContain("AppShell already wraps routes")
  })

  it("forbids importing raw context-menu in screen files", async () => {
    const messages = await lint(
      `import { ContextMenu } from "@/components/ui/context-menu"\nexport function Screen() {\n  return <ContextMenu />\n}\n`
    )
    const restricted = messages.filter(
      (m) => m.ruleId === "no-restricted-imports"
    )
    expect(restricted).toHaveLength(1)
    expect(restricted[0]?.message).toContain("rowMenuOpeners")
  })

  it("forbids raw <div> beside <Switch> in horizontal <Field>, allows <FieldContent>", async () => {
    const bad = await lint(
      `export function Screen() {\n  return (\n    <Field orientation="horizontal">\n      <div className="grid gap-1">\n        <FieldLabel htmlFor="x">Enabled</FieldLabel>\n      </div>\n      <Switch id="x" />\n    </Field>\n  )\n}\n`
    )
    expect(
      bad.some(
        (m) =>
          m.ruleId === "no-restricted-syntax" &&
          m.message.includes("FieldContent")
      )
    ).toBe(true)

    const good = await lint(
      `export function Screen() {\n  return (\n    <Field orientation="horizontal">\n      <Switch id="x" />\n      <FieldContent>\n        <FieldLabel htmlFor="x">Enabled</FieldLabel>\n      </FieldContent>\n    </Field>\n  )\n}\n`
    )
    expect(good.filter((m) => m.ruleId === "no-restricted-syntax")).toEqual([])
  })

  it("wants a <Switch> before its label", async () => {
    for (const label of [
      `<FieldContent><FieldLabel htmlFor="x">Enabled</FieldLabel></FieldContent>`,
      `<FieldLabel htmlFor="x">Enabled</FieldLabel>`,
    ]) {
      const found = async (inside: string) =>
        (
          await lint(
            `export function Screen() {\n  return (\n    <Field orientation="horizontal">${inside}</Field>\n  )\n}\n`
          )
        ).filter((m) => m.message.includes("before its label")).length
      expect(await found(`${label}<Switch id="x" />`)).toBe(1)
      expect(await found(`<Switch id="x" />${label}`)).toBe(0)
    }
  })

  it("forbids size='sm'/'xs' Button next to Input, allows default size", async () => {
    const bad = await lint(
      `export function Screen() {\n  return (\n    <div className="flex items-center gap-2">\n      <Input id="domain" />\n      <Button type="button" variant="outline" size="sm">Append</Button>\n    </div>\n  )\n}\n`
    )
    expect(
      bad.some(
        (m) =>
          m.ruleId === "no-restricted-syntax" &&
          m.message.includes("Match button height to sibling <Input>")
      )
    ).toBe(true)

    const good = await lint(
      `export function Screen() {\n  return (\n    <div className="flex items-center gap-2">\n      <Input id="domain" />\n      <Button type="button" variant="outline">Append</Button>\n    </div>\n  )\n}\n`
    )
    expect(good.filter((m) => m.ruleId === "no-restricted-syntax")).toEqual([])
  })

  it("forbids double 'Copy ' prefix in CopyButton label", async () => {
    const bad = await lint(
      `export function Screen() {\n  return <CopyButton value="abc" label="Copy password" />\n}\n`
    )
    expect(
      bad.some(
        (m) =>
          m.ruleId === "no-restricted-syntax" &&
          m.message.includes("CopyButton already prepends")
      )
    ).toBe(true)

    const badTpl = await lint(
      "export function Screen({ name }: { name: string }) {\n  return <CopyButton value=\"abc\" label={`Copy ${name}`} />\n}\n"
    )
    expect(
      badTpl.some(
        (m) =>
          m.ruleId === "no-restricted-syntax" &&
          m.message.includes("CopyButton already prepends")
      )
    ).toBe(true)

    const good = await lint(
      `export function Screen() {\n  return <CopyButton value="abc" label="password" />\n}\n`
    )
    expect(good.filter((m) => m.ruleId === "no-restricted-syntax")).toEqual([])
  })

  it("forbids placeholder on controls directly inside FilterField", async () => {
    const bad = await lint(
      `export function Screen() {\n  return (\n    <FilterField id="src" label="Source" active={false} onClear={() => {}}>\n      <MultiSelect options={[]} value={[]} onChange={() => {}} placeholder="All sources" />\n    </FilterField>\n  )\n}\n`
    )
    expect(
      bad.some(
        (m) =>
          m.ruleId === "no-restricted-syntax" &&
          m.message.includes("Omit placeholder on controls inside <FilterField>")
      )
    ).toBe(true)

    const good = await lint(
      `export function Screen() {\n  return (\n    <FilterField id="src" label="Source" active={false} onClear={() => {}}>\n      <MultiSelect options={[]} value={[]} onChange={() => {}} />\n    </FilterField>\n  )\n}\n`
    )
    expect(good.filter((m) => m.ruleId === "no-restricted-syntax")).toEqual([])
  })

  it("forbids raw <pre> in screens", async () => {
    const bad = await lint(
      `export function Screen() {\n  return <pre>hello</pre>\n}\n`
    )
    expect(
      bad.some(
        (m) =>
          m.ruleId === "no-restricted-syntax" && m.message.includes("CodeBlock")
      )
    ).toBe(true)
  })

  it("forbids a search box or filter bar beside a table, allows filters={...}", async () => {
    const isSibling = (m: { ruleId: string | null; message: string }) =>
      m.ruleId === "no-restricted-syntax" &&
      m.message.includes("Pass search and filters to the table")

    // The Aegis panel's first pass: a wrapped SearchInput above the table.
    const wrapped = await lint(
      `export function Screen() {\n  return (\n    <>\n      <div className="max-w-sm">\n        <SearchInput value={q} onChange={setQ} aria-label="Search" />\n      </div>\n      <DataTable data={rows} columns={columns} />\n    </>\n  )\n}\n`
    )
    expect(wrapped.some(isSibling)).toBe(true)

    const bareBar = await lint(
      `export function Screen() {\n  return (\n    <>\n      <FilterBar active={0} onClear={reset} />\n      <ListTable rows={rows} columns={columns} />\n    </>\n  )\n}\n`
    )
    expect(bareBar.some(isSibling)).toBe(true)

    const good = await lint(
      `export function Screen() {\n  const filterBar = (\n    <FilterBar active={0} onClear={reset} search={<SearchInput value={q} onChange={setQ} aria-label="Search" />} />\n  )\n  return (\n    <>\n      <PageHeader title="Items" />\n      <DataTable data={rows} columns={columns} filters={filterBar} />\n    </>\n  )\n}\n`
    )
    expect(good.some(isSibling)).toBe(false)

    const inline = await lint(
      `export function Screen() {\n  return <DataTable data={rows} columns={columns} filters={<FilterBar active={0} onClear={reset} />} />\n}\n`
    )
    expect(inline.some(isSibling)).toBe(false)
  })

  it("asks for method='dialog' on a page's form, not on one in an overlay", async () => {
    const isForm = (m: { ruleId: string | null; message: string }) =>
      m.ruleId === "no-restricted-syntax" && m.message.includes("method=")
    const screen = (jsx: string) =>
      lint(`export function Screen() {\n  return ${jsx}\n}\n`)

    expect(
      (await screen(`<form ref={formRef} noValidate onSubmit={save} />`)).some(
        isForm
      )
    ).toBe(true)
    for (const good of [
      `<form method="dialog" onSubmit={save} />`,
      `<form action={save} />`,
      `<DialogContent><form onSubmit={save} /></DialogContent>`,
      `<PopoverContent><div><form onSubmit={save} /></div></PopoverContent>`,
    ])
      expect((await screen(good)).some(isForm), good).toBe(false)
  })

  it("a standalone DefinitionList takes the card inset, not a fixed p-4", async () => {
    const lintList = async (className: string) =>
      (
        await lint(
          `export function Screen() {\n  return <DefinitionList className="${className}" />\n}\n`
        )
      ).filter((m) => m.ruleId === "no-restricted-syntax")

    expect(await lintList("surface p-(--surface-pad)")).toEqual([])
    expect(await lintList("p-(--surface-pad) surface")).toEqual([])
    for (const className of ["surface p-4", "p-4 surface", "p-(--page-px)"]) {
      const bad = await lintList(className)
      expect(bad, className).toHaveLength(1)
      expect(bad[0]?.message).toContain('"surface p-(--surface-pad)"')
    }
  })
})
