import { Check, ChevronDown } from "lucide-react";
import {
  Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentPropsWithoutRef, type KeyboardEvent, type ReactNode
} from "react";

export type SelectOption = {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
};

type NativeProps = Pick<ComponentPropsWithoutRef<"select">,
  "aria-label" | "aria-labelledby" | "className" | "defaultValue" | "disabled" |
  "id" | "name" | "onChange" | "required" | "title" | "value">;

export function WorkspaceSelect({
  options, onValueChange, onChange, value, defaultValue, className, disabled, required, name, title, id,
  "aria-label": ariaLabel, "aria-labelledby": labelledBy
}: NativeProps & { options: SelectOption[]; onValueChange?: (value: string) => void }) {
  const listId = useId();
  const first = options.find((option) => !option.disabled);
  const [internal, setInternal] = useState<string | null>(defaultValue == null ? null : String(defaultValue));
  const current = value == null ? internal ?? first?.value : String(value);
  const selected = options.findIndex((option) => option.value === current);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const trigger = useRef<HTMLButtonElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ query: "", at: 0 });
  const unavailable = disabled || !first;

  useEffect(() => {
    const form = select.current?.form;
    const reset = () => {
      setInternal(defaultValue == null ? null : String(defaultValue));
      setOpen(false);
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [defaultValue]);

  useLayoutEffect(() => {
    const popup = list.current;
    const button = trigger.current;
    if (!open || unavailable || !popup || !button) return;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 180), window.innerWidth - 16);
      const below = window.innerHeight - rect.bottom - 8;
      const above = rect.top - 8;
      const up = below < 180 && above > below;
      Object.assign(popup.style, {
        width: width + "px",
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + "px",
        maxHeight: Math.max(60, Math.min(280, up ? above : below)) + "px",
        top: up ? "auto" : rect.bottom + 4 + "px",
        bottom: up ? window.innerHeight - rect.top + 4 + "px" : "auto"
      });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !popup.contains(event.target) && !button.contains(event.target)) setOpen(false);
    };
    position();
    popup.showPopover();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      if (popup.matches(":popover-open")) popup.hidePopover();
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, unavailable]);

  useLayoutEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled || !select.current) return;
    setOpen(false);
    if (option.value !== current) {
      select.current.value = option.value;
      select.current.dispatchEvent(new Event("change", { bubbles: true }));
    }
    trigger.current?.focus({ preventScroll: true });
  }

  const enabled = options.flatMap((option, index) => option.disabled ? [] : [index]);

  function begin(index = selected) {
    search.current.query = "";
    setActive(enabled.includes(index) ? index : enabled[0] ?? -1);
    setOpen(true);
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event;
    if (key === "Tab") {
      setOpen(false);
      return;
    }
    if (key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (open) choose(active);
      else begin();
      return;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
      event.preventDefault();
      const last = enabled.length - 1;
      const offset = enabled.indexOf(active);
      const next = key === "Home" ? 0 : key === "End" ? last :
        key === "ArrowUp" ? Math.max(0, offset < 0 ? last : offset - 1) : Math.min(last, offset + 1);
      if (open) setActive(enabled[next] ?? -1);
      else begin(key === "Home" || key === "End" || selected < 0 ? enabled[key === "ArrowUp" ? last : next] : selected);
      return;
    }
    if (key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return;
    const now = Date.now();
    const character = key.toLocaleLowerCase();
    const query = now - search.current.at < 700 ? search.current.query + character : character;
    const start = Math.max(0, enabled.indexOf(open ? active : selected) + 1);
    const ordered = [...enabled.slice(start), ...enabled.slice(0, start)];
    const find = (prefix: string) => ordered.find((index) => options[index].label.toLocaleLowerCase().startsWith(prefix));
    const match = find(query) ?? find(character);
    if (match == null) return;
    event.preventDefault();
    if (!open) begin(match);
    else setActive(match);
    search.current = { query, at: now };
  }

  return (
    <div className={["custom-select", open && "open", className].filter(Boolean).join(" ")}>
      <button ref={trigger} id={id} type="button" className="custom-select-trigger" role="combobox"
        aria-label={ariaLabel ?? title} aria-labelledby={labelledBy}
        aria-expanded={open && !unavailable} aria-controls={open && !unavailable ? listId : undefined}
        aria-activedescendant={open && !unavailable && active >= 0 ? listId + "-" + active : undefined}
        aria-required={required} title={title} disabled={unavailable}
        onClick={() => open ? setOpen(false) : begin()} onKeyDown={keyDown} onBlur={() => setOpen(false)}>
        <span>{options[selected]?.label ?? first?.label ?? options[0]?.label ?? "—"}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <select ref={select} className="custom-select-native" tabIndex={-1} aria-hidden="true" name={name}
        disabled={disabled} required={required} value={current ?? ""}
        onInvalid={(event) => {
          event.preventDefault();
          trigger.current?.focus();
          begin();
        }}
        onChange={(event) => {
          setInternal(event.target.value);
          onValueChange?.(event.target.value);
          onChange?.(event);
        }}>
        {options.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
      </select>
      {open && !unavailable && <div ref={list} id={listId} className="custom-select-menu" role="listbox"
        aria-label={ariaLabel ?? title ?? "Options"} popover="manual" onMouseDown={(event) => event.preventDefault()}>
        {options.map((option, index) => (
          <div key={option.value} id={listId + "-" + index} role="option" aria-selected={index === selected}
            aria-disabled={option.disabled || undefined} className="custom-select-option" data-highlighted={index === active}
            onMouseMove={() => { if (!option.disabled) setActive(index); }} onClick={() => choose(index)}>
            <span className="custom-select-option-label">{option.label}</span>
            {option.description && <small>{option.description}</small>}
            {index === selected && <Check size={14} className="custom-select-option-check" aria-hidden="true" />}
          </div>
        ))}
      </div>}
    </div>
  );
}

function optionText(children: ReactNode): string {
  return Children.toArray(children).map((child) =>
    typeof child === "string" || typeof child === "number" ? String(child) : ""
  ).join("");
}

export function Select({ children, ...props }: NativeProps & { children: ReactNode }) {
  const options = Children.toArray(children).flatMap((child) => {
    if (!isValidElement<ComponentPropsWithoutRef<"option">>(child) || child.type !== "option") return [];
    const label = child.props.label ?? optionText(child.props.children);
    return [{ value: String(child.props.value ?? label), label, disabled: child.props.disabled }];
  });
  return <WorkspaceSelect {...props} options={options} />;
}
