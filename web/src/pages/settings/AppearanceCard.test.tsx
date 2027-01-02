import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { resetAppearanceForTests } from "@/hooks/theme";
import { json, renderApp, signedIn } from "@/test/app";

function open() {
  localStorage.clear();
  resetAppearanceForTests();
  renderApp("/settings/general", {
    "GET /auth/state": json(signedIn),
    "GET /settings/general": json({ instanceName: "Reelkeeper", logLevel: "info" }),
  });
  return screen.findByRole("heading", { name: "Appearance" });
}

beforeEach(() => {
  localStorage.clear();
});

describe("appearance card", () => {
  it("picks a theme at once and marks it", async () => {
    await open();
    const hc = screen.getByRole("button", { name: /High contrast/ });
    await userEvent.click(hc);
    expect(hc).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.theme).toBe("contrast");
  });

  it("says what Match system follows, and hides the builder", async () => {
    await open();
    expect(screen.getByText(/Following your computer's appearance/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Pick a colour")).not.toBeInTheDocument();
  });

  it("builds a custom accent with contrast checks and resets to orange", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: /^Custom/ }));
    const picker = screen.getByLabelText("Pick a colour");
    fireEvent.change(picker, { target: { value: "#f43f5e" } });
    expect(document.documentElement.style.getPropertyValue("--primary")).not.toBe("");
    expect(screen.getByLabelText("Your own colour")).toHaveValue("#f43f5e");
    expect(screen.getByText(/Button label \d+\.\d:1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    await userEvent.click(screen.getByRole("button", { name: "Reset to orange" }));
    expect(screen.getByLabelText("Your own colour")).toHaveValue("#f0a04b");
  });

  it("takes an accent typed by hand, with or without the #, and explains a wrong one", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: /^Custom/ }));
    const box = screen.getByLabelText("Your own colour");
    const saved = () =>
      JSON.parse(localStorage.getItem("reelkeeper.appearance") ?? "{}").customAccent;
    await userEvent.clear(box);
    await userEvent.type(box, "0EA5E9{Enter}");
    expect(box).toHaveValue("#0ea5e9");
    expect(saved()).toBe("#0ea5e9");
    expect(screen.getByRole("button", { name: "Sky" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.clear(box);
    await userEvent.type(box, "blue{Enter}");
    expect(box).toBeInvalid();
    expect(screen.getByText(/Use a colour like/)).toBeInTheDocument();
    expect(saved()).toBe("#0ea5e9");
    await userEvent.click(screen.getByRole("button", { name: "Sky" }));
    expect(box).toBeValid();
    expect(box).toHaveValue("#0ea5e9");
  });

  it("changes the background, which High contrast turns off", async () => {
    await open();
    const pick = screen.getByLabelText("Background");
    expect(pick).toHaveDisplayValue("Projector beam");
    await userEvent.selectOptions(pick, "Film reel");
    expect(document.documentElement.dataset.background).toBe("reel");
    await userEvent.click(screen.getByRole("button", { name: /High contrast/ }));
    expect(pick).toBeDisabled();
    expect(screen.getByText(/plain black background/)).toBeInTheDocument();
  });

  it("changes motion", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Off" }));
    expect(document.documentElement.dataset.motion).toBe("off");
    expect(screen.getByText(/No motion at all/)).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /Glow/ })).not.toBeInTheDocument();
  });

  it("turns titles under posters off and remembers it", async () => {
    await open();
    const sw = screen.getByRole("switch", { name: "Titles under posters" });
    expect(sw).toBeChecked();
    await userEvent.click(sw);
    expect(sw).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem("reelkeeper.appearance") ?? "{}").posterTitles).toBe(
      false,
    );
  });

  it("turns symbols on Queue buttons off and remembers it", async () => {
    await open();
    const sw = screen.getByRole("switch", { name: "Symbols on Queue buttons" });
    expect(sw).toBeChecked();
    await userEvent.click(sw);
    expect(sw).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem("reelkeeper.appearance") ?? "{}").queueSymbols).toBe(
      false,
    );
  });
});
