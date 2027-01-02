import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConfirmDialog } from "./ConfirmDialog";

afterEach(() => {
  cleanup();
});

describe("ConfirmDialog", () => {
  it("renders nothing when request is null", () => {
    const { container } = render(<ConfirmDialog request={null} onClose={() => undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders title, message and custom confirm label", () => {
    render(
      <ConfirmDialog
        request={{
          title: "Anular factura",
          message: "¿Seguro que deseas anular?",
          confirmLabel: "Anular",
          danger: true,
          onConfirm: () => undefined,
        }}
        onClose={() => undefined}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Anular factura")).toBeTruthy();
    expect(screen.getByText("¿Seguro que deseas anular?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Anular" })).toBeTruthy();
  });

  it("calls onConfirm and closes on success", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ConfirmDialog
        request={{
          title: "Confirmar acción",
          message: "Mensaje",
          onConfirm,
        }}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps dialog open when onConfirm throws", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error("boom"));
    const onClose = vi.fn();

    render(
      <ConfirmDialog
        request={{
          title: "Eliminar",
          message: "Se intentará borrar",
          onConfirm,
        }}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("calls onClose when clicking Cancelar", () => {
    const onClose = vi.fn();
    render(
      <ConfirmDialog
        request={{
          title: "Cancelar prueba",
          message: "Cerrar sin confirmar",
          onConfirm: () => undefined,
        }}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
