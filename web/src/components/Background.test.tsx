import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { resetAppearanceForTests } from "@/hooks/theme";
import { json, renderApp, signedIn } from "@/test/app";

const movie = (id: number) => ({
  id,
  title: `Movie ${id}`,
  year: 2000,
  genres: [],
  posterPath: `/p${id}.jpg`,
  versions: [],
});

function open(path: string, background: string, movies: unknown[]) {
  localStorage.setItem("reelkeeper.appearance", JSON.stringify({ theme: "dark", background }));
  resetAppearanceForTests();
  return renderApp(path, {
    "GET /auth/state": json(signedIn),
    "GET /movies": json(movies),
    "GET /series": json([]),
    "GET /movies/2": json({ ...movie(2), backdropPath: "/wide2.jpg" }),
  });
}

describe("background", () => {
  beforeEach(() => localStorage.clear());

  it("uses a movie's own picture on its page", async () => {
    const { container } = open("/movies/2", "still", [movie(1), movie(2), movie(3)]);
    await waitFor(() =>
      expect(container.querySelector<HTMLElement>(".scene-still")?.style.backgroundImage).toContain(
        "/w1280/wide2.jpg",
      ),
    );
  });

  it("falls back to the beam when the library has no artwork", async () => {
    const { container } = open("/", "wall", []);
    await waitFor(() => expect(container.querySelector(".scene-beam")).toBeInTheDocument());
  });

  it("draws nothing in High contrast", async () => {
    localStorage.setItem("reelkeeper.appearance", JSON.stringify({ theme: "contrast" }));
    resetAppearanceForTests();
    const { container, findAllByRole } = renderApp("/", { "GET /auth/state": json(signedIn) });
    await findAllByRole("heading");
    expect(container.querySelector(".scene")).not.toBeInTheDocument();
  });
});
