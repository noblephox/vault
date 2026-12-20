import { ESLint } from "eslint"
import { beforeAll, describe, expect, it } from "vitest"

const SCREEN_PATH = "app/demo/(ashy)/_components/guardrail-fixture.tsx"

describe("ESLint screen guardrails", () => {
  let eslint: ESLint

  beforeAll(() => {
    eslint = new ESLint({ cwd: process.cwd() })
  })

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
      `export function Screen() {\n  return (\n    <Field orientation="horizontal">\n      <FieldContent>\n        <FieldLabel htmlFor="x">Enabled</FieldLabel>\n      </FieldContent>\n      <Switch id="x" />\n    </Field>\n  )\n}\n`
    )
    expect(good.filter((m) => m.ruleId === "no-restricted-syntax")).toEqual([])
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
})
