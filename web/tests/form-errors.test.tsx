import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { StrictMode, useState } from "react"
import { renderToString } from "react-dom/server"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { DateField, DateTimeField } from "@/components/kit/date-field"
import { FormBar } from "@/components/kit/form-bar"
import { useFormErrors } from "@/components/kit/form-errors"
import { FormField } from "@/components/kit/form-layout"
import { useFormState } from "@/components/kit/form-state"
import { SearchInput } from "@/components/kit/search-input"
import { MultiSelect } from "@/components/kit/multi-select"
import { SecretField } from "@/components/kit/secret-field"
import { Field, FieldError } from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Slider } from "@/components/ui/slider"
import { ApiError, describeError } from "@/lib/api"

const scrolled = vi.fn()
beforeAll(() => {
  Element.prototype.scrollIntoView = scrolled
})

function Editor({ error }: { error?: unknown }) {
  const { formRef, errors, otherErrors, refuse, fail, clears } = useFormErrors([
    "name",
    "owner",
  ])
  const [name, setName] = useState("")
  const edit = clears("name", setName)
  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (error) fail(error)
        else refuse({ name: "Name is required." })
      }}
    >
      <Field>
        <input aria-label="Title" />
      </Field>
      <Field data-invalid={Boolean(errors.name) || undefined}>
        <input
          aria-label="Name"
          value={name}
          aria-invalid={Boolean(errors.name) || undefined}
          onChange={(event) => edit(event.target.value)}
        />
        {errors.name ? <FieldError>{errors.name}</FieldError> : null}
      </Field>
      <FormBar status="Unsaved changes" errors={otherErrors}>
        <button type="submit">Save</button>
      </FormBar>
    </form>
  )
}

describe("useFormErrors", () => {
  it("a refused save puts the cursor in the first wrong field, its message shown once, until it is edited", async () => {
    render(<Editor />)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    const name = screen.getByLabelText("Name")
    await waitFor(() => expect(name).toHaveFocus())
    expect(scrolled).toHaveBeenCalled()
    expect(screen.getAllByText("Name is required.")).toHaveLength(1)

    fireEvent.change(name, { target: { value: "x" } })
    expect(screen.queryByText("Name is required.")).toBeNull()
    expect(name).not.toHaveAttribute("aria-invalid")

    // Refused again: the cursor comes back.
    name.blur()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(name).toHaveFocus())
  })

  it("an error that is not a 422 is said in the bar", () => {
    const error = new ApiError(500, "The database is down.")
    render(<Editor error={error} />)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByRole("alert")).toHaveTextContent(describeError(error))
  })

  it("a refused save with no wrong field focuses the reason, and the next try never drops focus", async () => {
    function Retry() {
      const { formRef, otherErrors, fail, reset } = useFormErrors([])
      return (
        <form
          ref={formRef}
          onSubmit={(event) => {
            event.preventDefault()
            fail(new ApiError(500, "The database is down."))
          }}
        >
          <button type="button" onClick={reset}>
            Try again
          </button>
          <FormBar status="Not created yet" errors={otherErrors}>
            <button type="submit">Save</button>
          </FormBar>
        </form>
      )
    }
    render(
      <StrictMode>
        <Retry />
      </StrictMode>
    )
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    const reason = document.querySelector("[data-slot=form-bar-errors]")
    expect(reason).toHaveFocus()
    // Focus on the alert itself would have it read twice.
    expect(reason).toContainElement(screen.getByRole("alert"))
    expect(reason).not.toHaveAttribute("role")

    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await waitFor(() =>
      expect(
        document.querySelector("[data-slot=form-bar-status]")
      ).toHaveFocus()
    )
  })
})

describe("MultiSelect in a form", () => {
  it("shows every pick", () => {
    render(
      <MultiSelect
        id="tags"
        aria-label="Tags"
        value={["a", "b", "c"]}
        onChange={() => {}}
        options={["a", "b", "c"].map((value) => ({
          value,
          label: `tag ${value}`,
        }))}
      />
    )
    const trigger = document.getElementById("tags")!
    for (const text of ["tag a", "tag b", "tag c"])
      expect(trigger).toHaveTextContent(text)
  })
})

function Page({
  isNew,
  onSave,
}: {
  isNew?: boolean
  onSave?: (changes: unknown) => void
}) {
  const { form, formRef } = useFormState(
    { name: "alpha", tags: ["a", "b"], size: 4 as number | null },
    {
      name: { label: "Name", check: (v) => (v ? null : "Enter a name") },
      tags: { label: "Tags" },
      size: {
        label: "Size",
        show: (v) => `${v} GB`,
        check: (v) => (v === null ? "Enter a size" : null),
      },
    },
    { isNew }
  )
  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (form.check()) onSave?.(form.changes)
      }}
    >
      <FormField form={form} name="size" id="size" hint="In gigabytes">
        {({ id, value, onChange, invalid }) => (
          <input
            id={id}
            value={value ?? ""}
            aria-invalid={invalid}
            onChange={(e) => onChange(Number(e.target.value) || null)}
          />
        )}
      </FormField>
      <FormField form={form} name="name" id="name">
        {({ id, value, onChange, invalid }) => (
          <input
            id={id}
            value={value}
            aria-invalid={invalid}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </FormField>
      <FormField form={form} name="tags" id="tags-b" optional>
        {({ id, value, onChange }) => (
          <button
            type="button"
            id={id}
            onClick={() => onChange([...value].reverse())}
          >
            Reorder
          </button>
        )}
      </FormField>
      <FormBar form={form}>
        <button type="submit">Save</button>
      </FormBar>
    </form>
  )
}

describe("useFormState", () => {
  const bar = () =>
    document.querySelector("[data-slot=form-bar-status]")!.textContent
  const type = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id)!, { target: { value } })

  it("one press marks every wrong field; the bar names each in page order and leads to it", async () => {
    render(<Page />)
    type("size", "")
    type("name", "")
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByText("Enter a name")).toBeVisible()
    expect(screen.getByText("Enter a size")).toBeVisible()
    // The error takes the hint's place.
    expect(screen.queryByText("In gigabytes")).toBeNull()
    expect(bar()).toBe("2 fields to fix: Name, Size")
    await waitFor(() =>
      expect(document.getElementById("size")).toHaveFocus()
    )
    fireEvent.click(screen.getByRole("button", { name: "Name" }))
    expect(document.getElementById("name")).toHaveFocus()

    type("name", "beta")
    expect(bar()).toBe("1 field to fix: Size")
  })

  it("an edited field says what it was, in its hint's place, and undoes itself", () => {
    const onSave = vi.fn()
    render(<Page onSave={onSave} />)
    expect(bar()).toBe("No changes yet")
    // The same tags in another order: no change.
    fireEvent.click(screen.getByText("Reorder"))
    expect(bar()).toBe("No changes yet")

    type("size", "16")
    type("name", "beta")
    expect(bar()).toBe("2 changes")
    expect(screen.getByText("Was 4 GB")).toBeVisible()
    expect(screen.queryByText("In gigabytes")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Undo Size" }))
    expect(document.getElementById("size")).toHaveValue("4")
    expect(document.getElementById("size")).toHaveFocus()
    expect(screen.getByText("In gigabytes")).toBeVisible()
    expect(bar()).toBe("1 change")

    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(onSave).toHaveBeenCalledWith([
      { name: "name", label: "Name", from: "alpha", to: "beta" },
    ])
  })

  it("a New page has nothing to compare with", () => {
    render(<Page isNew />)
    type("name", "beta")
    expect(screen.queryByText(/^Was /)).toBeNull()
    expect(bar()).toBe("Not created yet")
  })

  it("discard resets DateTimeField invalid time drafts and clears external errors", () => {
    function FreezeForm() {
      const [freezeErr, setFreezeErr] = useState<string | null>(null)
      const { form, formRef } = useFormState(
        { name: "Workspace", freezeAt: "2026-12-19T02:00" },
        {
          name: { label: "Name" },
          freezeAt: { label: "Freeze (UTC)", check: () => freezeErr },
        }
      )
      return (
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault()
            form.check()
          }}
        >
          <FormField form={form} name="name" id="f-name">
            {({ id, value, onChange }) => (
              <input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            form={form}
            name="freezeAt"
            id="f-freeze"
            error={freezeErr}
          >
            {({ id, value, onChange, invalid }) => (
              <DateTimeField
                id={id}
                label="Freeze (UTC)"
                value={value}
                onChange={onChange}
                onTimeErrorChange={setFreezeErr}
                aria-invalid={invalid}
              />
            )}
          </FormField>
          <FormBar form={form}>
            <button type="button" onClick={form.discard}>
              Discard
            </button>
            <button type="submit">Save</button>
          </FormBar>
        </form>
      )
    }

    render(<FreezeForm />)
    const timeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    fireEvent.change(timeInput, { target: { value: "99:99" } })
    fireEvent.blur(timeInput)
    expect(
      screen.getByText("A time from 00:00 to 23:59; 02:00 is still set")
    ).toBeInTheDocument()

    type("f-name", "Other Change")
    fireEvent.click(screen.getByRole("button", { name: "Discard" }))

    const resetTimeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    expect(resetTimeInput).toHaveValue("02:00")
    expect(
      screen.queryByText(/A time from 00:00 to 23:59/)
    ).not.toBeInTheDocument()
  })

  it("clears a refused external check error as soon as the invalid time draft is reverted", () => {
    function FreezeForm() {
      const [freezeErr, setFreezeErr] = useState<string | null>(null)
      const { form, formRef } = useFormState(
        { name: "Workspace", freezeAt: "2026-12-19T02:00" },
        {
          name: { label: "Name" },
          freezeAt: { label: "Freeze (UTC)", check: () => freezeErr },
        }
      )
      return (
        <form
          ref={formRef}
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            form.check()
          }}
        >
          <FormField form={form} name="name" id="f2-name">
            {({ id, value, onChange }) => (
              <input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            form={form}
            name="freezeAt"
            id="f2-freeze"
            error={freezeErr}
          >
            {({ id, value, onChange, invalid }) => (
              <DateTimeField
                id={id}
                label="Freeze (UTC)"
                value={value}
                onChange={onChange}
                onTimeErrorChange={setFreezeErr}
                aria-invalid={invalid}
              />
            )}
          </FormField>
          <FormBar form={form}>
            <button type="submit">Save</button>
          </FormBar>
        </form>
      )
    }

    render(<FreezeForm />)
    type("f2-name", "Valid Edit")
    const timeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    fireEvent.change(timeInput, { target: { value: "99:99" } })
    fireEvent.blur(timeInput)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(bar()).toBe("1 field to fix: Freeze (UTC)")

    fireEvent.change(timeInput, { target: { value: "" } })
    fireEvent.blur(timeInput)
    expect(timeInput).toHaveValue("02:00")
    expect(
      screen.queryByText(/A time from 00:00 to 23:59/)
    ).not.toBeInTheDocument()
    expect(
      document.querySelector("[data-name='freezeAt']")
    ).not.toHaveAttribute("data-invalid")
    expect(bar()).toBe("1 change")
  })

  it("refuses submit when DateTimeField holds an unblurred invalid time draft", () => {
    const onSave = vi.fn()
    function UnblurredFreezeForm() {
      const [freezeErr, setFreezeErr] = useState<string | null>(null)
      const { form, formRef } = useFormState(
        { name: "Workspace", freezeAt: "2026-12-19T02:00" },
        {
          name: { label: "Name" },
          freezeAt: { label: "Freeze (UTC)", check: () => freezeErr },
        }
      )
      return (
        <form
          ref={formRef}
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (form.check()) onSave(form.draft)
          }}
        >
          <FormField form={form} name="name" id="f3-name">
            {({ id, value, onChange }) => (
              <input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            form={form}
            name="freezeAt"
            id="f3-freeze"
            error={freezeErr}
          >
            {({ id, value, onChange, invalid }) => (
              <DateTimeField
                id={id}
                label="Freeze (UTC)"
                value={value}
                onChange={onChange}
                onTimeErrorChange={setFreezeErr}
                aria-invalid={invalid}
              />
            )}
          </FormField>
          <FormBar form={form}>
            <button type="submit">Save</button>
          </FormBar>
        </form>
      )
    }

    render(<UnblurredFreezeForm />)
    type("f3-name", "Direct Submit")
    const timeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    fireEvent.change(timeInput, { target: { value: "99:99" } })

    // Submit without blurring timeInput first (matches Enter / Ctrl+S / direct Save click).
    fireEvent.submit(timeInput.closest("form")!)
    expect(onSave).not.toHaveBeenCalled()
    expect(bar()).toBe("1 field to fix: Freeze (UTC)")
    expect(
      screen.getByText("A time from 00:00 to 23:59; 02:00 is still set")
    ).toBeInTheDocument()
    expect(document.querySelector("[data-name='freezeAt']")).toHaveAttribute(
      "data-invalid",
      "true"
    )

    // Clearing the invalid draft and submitting immediately reverts and saves cleanly.
    fireEvent.change(timeInput, { target: { value: "" } })
    fireEvent.submit(timeInput.closest("form")!)
    expect(timeInput).toHaveValue("02:00")
    expect(onSave).toHaveBeenCalledWith({
      name: "Direct Submit",
      freezeAt: "2026-12-19T02:00",
    })
  })

  it("passes from/to role to show so secret fields distinguish old and new values in changes", () => {
    const onSave = vi.fn()
    function SecretForm() {
      const { form } = useFormState(
        { signingKey: "wk_old" },
        {
          signingKey: {
            label: "Webhook signing key",
            show: (_value, role) => (role === "to" ? "new key" : "current"),
          },
        }
      )
      return (
        <div>
          <button
            type="button"
            onClick={() => form.set("signingKey", "wk_new")}
          >
            Rotate
          </button>
          <button type="button" onClick={() => onSave(form.changes)}>
            Inspect
          </button>
        </div>
      )
    }

    render(<SecretForm />)
    fireEvent.click(screen.getByRole("button", { name: "Rotate" }))
    fireEvent.click(screen.getByRole("button", { name: "Inspect" }))
    expect(onSave).toHaveBeenCalledWith([
      {
        name: "signingKey",
        label: "Webhook signing key",
        from: "current",
        to: "new key",
      },
    ])
  })

  it("P1-2 & P1-6: invalid DateTimeField time marks only HH:MM input invalid, wires aria-describedby, focuses HH:MM on Save, and enables Discard/FormBar problems", async () => {
    function FreezeForm() {
      const [freezeErr, setFreezeErr] = useState<string | null>(null)
      const { form, formRef } = useFormState(
        { name: "Workspace", freezeAt: "2026-12-19T02:00" },
        {
          name: { label: "Name" },
          freezeAt: { label: "Freeze (UTC)", check: () => freezeErr },
        }
      )
      return (
        <form
          ref={formRef}
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            form.check()
          }}
        >
          <FormField form={form} name="name" id="p1-name">
            {({ id, value, onChange }) => (
              <input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            form={form}
            name="freezeAt"
            id="p1-freeze"
            error={freezeErr}
          >
            {({ id, value, onChange, invalid }) => (
              <DateTimeField
                id={id}
                label="Freeze (UTC)"
                value={value}
                onChange={onChange}
                onTimeErrorChange={setFreezeErr}
                aria-invalid={invalid}
              />
            )}
          </FormField>
          <FormBar form={form}>
            <button
              type="button"
              disabled={!form.dirty}
              onClick={form.discard}
            >
              Discard
            </button>
            <button type="submit" disabled={!form.dirty}>
              Save
            </button>
          </FormBar>
        </form>
      )
    }

    render(<FreezeForm />)
    const dateBtn = document.getElementById("p1-freeze")!
    const timeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    const discardBtn = screen.getByRole("button", { name: "Discard" })
    const saveBtn = screen.getByRole("button", { name: "Save" })

    expect(discardBtn).toBeDisabled()
    expect(bar()).toBe("No changes yet")

    // Invalid time alone updates FormBar and enables Discard/Save.
    fireEvent.change(timeInput, { target: { value: "25:99" } })
    fireEvent.blur(timeInput)

    await waitFor(() => expect(bar()).toBe("1 field to fix: Freeze (UTC)"))
    expect(discardBtn).not.toBeDisabled()
    expect(saveBtn).not.toBeDisabled()

    // Only HH:MM input is aria-invalid, and it has aria-describedby pointing to FieldError.
    expect(dateBtn).not.toHaveAttribute("aria-invalid")
    expect(timeInput).toHaveAttribute("aria-invalid", "true")
    expect(timeInput).toHaveAttribute("aria-describedby", "p1-freeze-note")
    expect(timeInput).toHaveAccessibleDescription(
      "A time from 00:00 to 23:59; 02:00 is still set"
    )

    // Save refusal focuses the HH:MM input, not the valid DateField button.
    fireEvent.click(saveBtn)
    await waitFor(() => expect(timeInput).toHaveFocus())

    // Discard clears the invalid draft and restores clean bar state.
    fireEvent.click(discardBtn)
    const resetTimeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    expect(resetTimeInput).toHaveValue("02:00")
    await waitFor(() => expect(bar()).toBe("No changes yet"))
    expect(discardBtn).toBeDisabled()
  })

  it("P1-3: clicking FormField label for DateField or DateTimeField does not open the calendar popover", () => {
    function DateForm() {
      const { form } = useFormState(
        { maint: "2026-12-15", freezeAt: "2026-12-19T02:00" },
        {
          maint: { label: "Maintenance" },
          freezeAt: { label: "Freeze (UTC)" },
        }
      )
      return (
        <form>
          <FormField form={form} name="maint" id="p1-3-maint">
            {({ id, labelId, value, onChange }) => (
              <DateField
                id={id}
                labelledBy={labelId}
                value={value}
                onChange={onChange}
              />
            )}
          </FormField>
          <FormField form={form} name="freezeAt" id="p1-3-freeze">
            {({ id, value, onChange }) => (
              <DateTimeField
                id={id}
                label="Freeze (UTC)"
                value={value}
                onChange={onChange}
              />
            )}
          </FormField>
        </form>
      )
    }

    const { container } = render(<DateForm />)
    const maintLabel = container.querySelector<HTMLLabelElement>(
      'label[for="p1-3-maint"]'
    )!
    const freezeLabel = container.querySelector<HTMLLabelElement>(
      'label[for="p1-3-freeze"]'
    )!
    const maintBtn = document.getElementById("p1-3-maint")!
    const freezeBtn = document.getElementById("p1-3-freeze")!

    const maintEvent = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    })
    maintLabel.dispatchEvent(maintEvent)
    expect(maintEvent.defaultPrevented).toBe(true)
    expect(maintBtn).toHaveAttribute("aria-expanded", "false")

    const freezeEvent = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    })
    freezeLabel.dispatchEvent(freezeEvent)
    expect(freezeEvent.defaultPrevented).toBe(true)
    expect(freezeBtn).toHaveAttribute("aria-expanded", "false")
  })

  it("P1-11 & P1-12: unblurred invalid DateTimeField draft marks form dirty, validates on Cmd+S/submit with HH:MM focus, and keeps valid DateField text-foreground", async () => {
    function CleanFreezeForm() {
      const [freezeErr, setFreezeErr] = useState<string | null>(null)
      const { form, formRef } = useFormState(
        { name: "Workspace", freezeAt: "2026-12-19T02:00" },
        {
          name: { label: "Name" },
          freezeAt: { label: "Freeze (UTC)", check: () => freezeErr },
        }
      )
      return (
        <form
          ref={formRef}
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            form.check()
          }}
        >
          <FormField
            form={form}
            name="freezeAt"
            id="p1-11-freeze"
            error={freezeErr}
          >
            {({ id, value, onChange, invalid }) => (
              <DateTimeField
                id={id}
                label="Freeze (UTC)"
                value={value}
                onChange={onChange}
                onTimeErrorChange={setFreezeErr}
                aria-invalid={invalid}
              />
            )}
          </FormField>
          <FormBar form={form}>
            <button
              type="button"
              disabled={!form.dirty}
              onClick={form.discard}
            >
              Discard
            </button>
            <button type="submit" disabled={!form.dirty}>
              Save
            </button>
          </FormBar>
        </form>
      )
    }

    render(<CleanFreezeForm />)
    const dateBtn = document.getElementById("p1-11-freeze")!
    const timeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    const discardBtn = screen.getByRole("button", { name: "Discard" })
    const saveBtn = screen.getByRole("button", { name: "Save" })

    expect(bar()).toBe("No changes yet")
    expect(saveBtn).toBeDisabled()
    expect(discardBtn).toBeDisabled()

    // Unblurred invalid draft marks form dirty and enables Save/Discard.
    timeInput.focus()
    fireEvent.change(timeInput, { target: { value: "25:99" } })
    expect(bar()).toBe("1 change")
    expect(saveBtn).not.toBeDisabled()
    expect(discardBtn).not.toBeDisabled()

    // Submitting without blurring validates, surfaces error, keeps focus on HH:MM,
    // and keeps the valid DateField trigger in neutral text-foreground.
    fireEvent.submit(timeInput.closest("form")!)
    await waitFor(() => expect(bar()).toBe("1 field to fix: Freeze (UTC)"))
    expect(timeInput).toHaveAttribute("aria-invalid", "true")
    expect(dateBtn).not.toHaveAttribute("aria-invalid")
    expect(dateBtn).toHaveClass("text-foreground")
    await waitFor(() => expect(timeInput).toHaveFocus())

    // Reverting to the original valid time clears dirty and returns to clean state.
    fireEvent.change(timeInput, { target: { value: "02:00" } })
    await waitFor(() => expect(bar()).toBe("No changes yet"))
    expect(saveBtn).toBeDisabled()
    expect(discardBtn).toBeDisabled()
  })

  it("P1-16: Undo button prevents mousedown blur so clicking Undo while DateTimeField has an unblurred invalid time reverts on the first click without error flash", async () => {
    const onTimeErrorSpy = vi.fn()
    function FreezeUndoForm() {
      const [freezeErr, setFreezeErr] = useState<string | null>(null)
      const { form, formRef } = useFormState(
        { freezeAt: "2026-12-19T02:00" },
        {
          freezeAt: { label: "Freeze (UTC)", check: () => freezeErr },
        }
      )
      return (
        <form ref={formRef} noValidate>
          <FormField
            form={form}
            name="freezeAt"
            id="p1-16-freeze"
            error={freezeErr}
          >
            {({ id, value, onChange, invalid }) => (
              <DateTimeField
                id={id}
                label="Freeze (UTC)"
                value={value}
                onChange={onChange}
                onTimeErrorChange={(err) => {
                  onTimeErrorSpy(err)
                  setFreezeErr(err)
                }}
                aria-invalid={invalid}
              />
            )}
          </FormField>
          <button
            type="button"
            onClick={() => form.set("freezeAt", "2026-12-22T02:00")}
          >
            Change date
          </button>
          <FormBar form={form}>
            <button type="submit" disabled={!form.dirty}>
              Save
            </button>
          </FormBar>
        </form>
      )
    }

    render(<FreezeUndoForm />)
    fireEvent.click(screen.getByRole("button", { name: "Change date" }))
    const dateBtn = document.getElementById("p1-16-freeze")!
    const timeInput = screen.getByRole("textbox", {
      name: "Freeze (UTC) time, HH:MM",
    })
    const undoBtn = screen.getByRole("button", { name: "Undo Freeze (UTC)" })

    // Focus HH:MM and type an unblurred invalid time.
    timeInput.focus()
    fireEvent.change(timeInput, { target: { value: "25:99" } })
    onTimeErrorSpy.mockClear()

    // mousedown on Undo must be defaultPrevented so HH:MM does not blur and swap/shift FieldNote.
    const downEvent = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    })
    undoBtn.dispatchEvent(downEvent)
    expect(downEvent.defaultPrevented).toBe(true)
    expect(document.querySelector('[data-slot="field-was"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="field-error-row"]')).toBeNull()

    // First click reverts both date and time, clears dirty/error without flashing an error, and focuses the field.
    fireEvent.click(undoBtn)
    expect(dateBtn).toHaveTextContent("19 Dec 2026")
    expect(timeInput).toHaveValue("02:00")
    expect(timeInput).not.toHaveAttribute("aria-invalid")
    expect(document.activeElement).toBe(dateBtn)
    expect(onTimeErrorSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("00:00 to 23:59")
    )
    await waitFor(() => expect(bar()).toBe("No changes yet"))
  })
})

describe("FormField marks its control", () => {
  const refused = (ok: boolean) => (ok ? null : "Refused")
  const marks = (name: string) =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        `[data-name=${name}] [aria-invalid]`
      )
    )

  function Marks() {
    const [timeError, setTimeError] = useState<string | null>(null)
    const { form, formRef } = useFormState(
      { rate: 10, secret: "a", mode: "b", at: "2026-12-19T02:00", name: "" },
      {
        rate: { label: "Rate", check: (v) => refused(v > 50) },
        secret: { label: "Secret", check: (v) => refused(v !== "a") },
        mode: { label: "Mode", check: (v) => refused(v !== "b") },
        at: { label: "At", check: (v) => refused(v > "2027") },
        name: { label: "Name", check: (v) => refused(Boolean(v)) },
      }
    )
    return (
      <form
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault()
          form.check()
        }}
      >
        <FormField form={form} name="rate" id="m-rate">
          {({ id, value }) => <Slider id={id} value={[value]} />}
        </FormField>
        <FormField form={form} name="secret" id="m-secret">
          {({ id, value }) => (
            <SecretField id={id} label="Secret" value={value} />
          )}
        </FormField>
        <FormField form={form} name="mode" id="m-mode">
          {({ id, value }) => (
            <RadioGroup id={id} value={value}>
              <RadioGroupItem value="a" aria-label="A" />
              <RadioGroupItem value="b" aria-label="B" />
            </RadioGroup>
          )}
        </FormField>
        <FormField form={form} name="at" id="m-at" error={timeError}>
          {({ id, value, onChange }) => (
            <DateTimeField
              id={id}
              label="At"
              value={value}
              onChange={onChange}
              onTimeErrorChange={setTimeError}
            />
          )}
        </FormField>
        <FormField form={form} name="name" id="m-name">
          {({ id, value, onChange, invalid }) => (
            <input
              id={id}
              value={value}
              aria-invalid={invalid}
              onChange={(event) => onChange(event.target.value)}
            />
          )}
        </FormField>
        <button
          type="button"
          onClick={() => {
            form.set("rate", 60)
            form.set("secret", "b")
            form.set("mode", "a")
            form.set("at", "2028-01-01T02:00")
            form.set("name", "x")
          }}
        >
          Mend
        </button>
        <FormBar form={form}>
          <button type="submit">Save</button>
        </FormBar>
      </form>
    )
  }

  it("on the part that takes focus, passed `invalid` or not, until the error goes", () => {
    render(<Marks />)
    expect(document.querySelector("[aria-invalid]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(marks("rate")).toEqual([document.querySelector("input[type=range]")])
    expect(marks("secret")).toEqual([document.getElementById("m-secret")])
    expect(marks("mode")).toEqual(screen.getAllByRole("radio"))
    expect(marks("at")).toHaveLength(2)
    expect(marks("name")).toEqual([document.getElementById("m-name")])
    for (const el of document.querySelectorAll("[aria-invalid]"))
      expect(el).toHaveAttribute("aria-invalid", "true")

    // The bar leads to each: the group to its chosen option.
    fireEvent.click(screen.getByRole("button", { name: "Rate" }))
    expect(document.querySelector("input[type=range]")).toHaveFocus()
    fireEvent.click(screen.getByRole("button", { name: "Mode" }))
    expect(screen.getByRole("radio", { name: "B" })).toHaveFocus()

    fireEvent.click(screen.getByRole("button", { name: "Mend" }))
    expect(document.querySelector("[aria-invalid]")).toBeNull()
  })

  it("not where the control marks its own wrong half", () => {
    render(<Marks />)
    const time = screen.getByRole("textbox", { name: "At time, HH:MM" })
    fireEvent.change(time, { target: { value: "25:99" } })
    fireEvent.blur(time)
    expect(marks("at")).toEqual([time])
  })

  it("Slider puts its own aria-invalid on the range input", () => {
    const { rerender } = render(<Slider value={[1]} aria-invalid />)
    const input = document.querySelector("input[type=range]")
    expect(Array.from(document.querySelectorAll("[aria-invalid]"))).toEqual([
      input,
    ])
    rerender(<Slider value={[1]} aria-invalid={false} />)
    expect(document.querySelector("[aria-invalid]")).toBeNull()
  })
})

describe("text typed before hydration", () => {
  const saved = {
    name: "alpha",
    due: "2026-12-06T06:00",
    note: "First line",
    token: "tok_1",
  }
  function EarlyForm() {
    const { form, formRef } = useFormState(saved, {
      name: { label: "Name" },
      due: { label: "Due" },
      note: { label: "Note" },
      token: { label: "Token" },
    })
    return (
      <form ref={formRef} aria-label="Early">
        <input
          type="text"
          aria-label="Name"
          value={form.draft.name}
          onChange={(event) => form.set("name", event.target.value)}
        />
        <DateTimeField
          id="due"
          label="Due"
          value={form.draft.due}
          onChange={(value) => form.set("due", value)}
        />
        <textarea
          aria-label="Note"
          value={form.draft.note}
          onChange={(event) => form.set("note", event.target.value)}
        />
        <SecretField id="token" label="token" value={form.draft.token} />
        <output>{JSON.stringify(form.changes)}</output>
        <button type="button" onClick={form.discard}>
          Discard
        </button>
      </form>
    )
  }
  const ui = (
    <StrictMode>
      <EarlyForm />
    </StrictMode>
  )
  const changes = () => JSON.parse(screen.getByRole("status").textContent!)

  it("counts as an edit, in a filled textarea too, and can be discarded", async () => {
    const consoleError = vi.spyOn(console, "error")
    const container = document.createElement("div")
    document.body.append(container)
    container.innerHTML = renderToString(ui)
    const name = screen.getByLabelText<HTMLInputElement>("Name")
    const note = screen.getByLabelText<HTMLTextAreaElement>("Note")
    // A password manager's fill of the read-only secret is no edit.
    container.querySelector<HTMLInputElement>("#token")!.value = "filled"
    name.value = "alpha-two"
    screen.getByLabelText<HTMLInputElement>("Due time, HH:MM").value = "0930"
    note.value = "First line, more"
    note.focus()
    note.setSelectionRange(3, 3)
    render(ui, { container, hydrate: true })

    await waitFor(() => expect(changes()).toHaveLength(3))
    expect(changes()).toEqual([
      { name: "name", label: "Name", from: "alpha", to: "alpha-two" },
      {
        name: "due",
        label: "Due",
        from: "2026-12-06T06:00",
        to: "2026-12-06T09:30",
      },
      {
        name: "note",
        label: "Note",
        from: "First line",
        to: "First line, more",
      },
    ])
    expect(name.value).toBe("alpha-two")
    expect(note.value).toBe("First line, more")
    expect(note.selectionStart).toBe(3)

    fireEvent.click(screen.getByRole("button", { name: "Discard" }))
    expect(changes()).toEqual([])
    expect(name.value).toBe("alpha")
    expect(note.value).toBe("First line")
    expect(consoleError).not.toHaveBeenCalled()
    consoleError.mockRestore()
    container.remove()
  })

  it("counts a search box inside a form once, though both hand it over", async () => {
    const heard = vi.fn()
    function SearchForm() {
      const { form, formRef } = useFormState(
        { query: "" },
        { query: { label: "Query" } }
      )
      return (
        <form ref={formRef}>
          <SearchInput
            aria-label="Find"
            value={form.draft.query}
            onChange={(value) => {
              heard(value)
              form.set("query", value)
            }}
          />
          <output>{JSON.stringify(form.changes)}</output>
        </form>
      )
    }
    const search = (
      <StrictMode>
        <SearchForm />
      </StrictMode>
    )
    const container = document.createElement("div")
    document.body.append(container)
    container.innerHTML = renderToString(search)
    const field = screen.getByLabelText<HTMLInputElement>("Find")
    field.value = "audit"
    field.focus()
    field.setSelectionRange(2, 2)
    render(search, { container, hydrate: true })

    await waitFor(() => expect(changes()).toHaveLength(1))
    expect(heard.mock.calls).toEqual([["audit"]])
    expect(field.value).toBe("audit")
    expect(field.selectionStart).toBe(2)
    container.remove()
  })

  it("changes nothing in a form nobody typed into", async () => {
    render(ui)
    await act(async () => {})
    expect(changes()).toEqual([])
  })
})
