import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { StaffTotal } from "./StaffTotal";

afterEach(() => {
  cleanup();
});

describe("StaffTotal", () => {
  it("renders USD amount without Bs when no rate or storedBs is given", () => {
    render(<StaffTotal usdAmount={12.5} />);
    expect(screen.getByText("12,50$")).toBeTruthy();
    expect(screen.queryByText(/Bs /)).toBeNull();
  });

  it("computes Bs equivalent from BCV rate", () => {
    render(<StaffTotal usdAmount={10} tasa={50} />);
    expect(screen.getByText("10,00$")).toBeTruthy();
    expect(screen.getByText(/Bs /)).toBeTruthy();
    expect(screen.getByTitle("Equivalente BCV del día").textContent).toContain("500");
  });

  it("prefers live BCV rate and falls back to storedBs when tasa is unavailable", () => {
    render(<StaffTotal usdAmount={10} tasa={50} storedBs={625} />);
    expect(screen.getByTitle("Equivalente BCV del día").textContent).toContain("500");
    cleanup();
    render(<StaffTotal usdAmount={10} tasa={null} storedBs={625} />);
    expect(screen.getByTitle("Equivalente BCV del día").textContent).toContain("625");
  });
});
