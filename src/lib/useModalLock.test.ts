import { createElement, useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useModalLock } from "./useModalLock";

function TicketHarness() {
  const [nombre, setNombre] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalLock({
    open: true,
    containerRef: dialogRef,
    onClose: () => undefined,
  });
  return createElement(
    "div",
    { ref: dialogRef },
    createElement("button", { type: "button" }, "Cerrar"),
    createElement("input", {
      "aria-label": "Nombre del cliente",
      value: nombre,
      onChange: (event: { target: { value: string } }) => setNombre(event.target.value),
    }),
  );
}

describe("useModalLock", () => {
  it("keeps focus in a field while the parent re-renders on each keystroke", async () => {
    render(createElement(TicketHarness));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const input = screen.getByLabelText("Nombre del cliente") as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: "A" } });
    fireEvent.change(input, { target: { value: "AL" } });
    fireEvent.change(input, { target: { value: "ALD" } });

    expect(input.value).toBe("ALD");
    expect(document.activeElement).toBe(input);
  });
});
