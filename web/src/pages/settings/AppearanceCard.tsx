import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { controlClass, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import {
  type BackgroundId,
  backgrounds,
  type Motion,
  type Theme,
  themes,
  useAppearance,
} from "@/hooks/theme";
import { accentPresets, buildCustomTheme, contrastChecks } from "@/lib/color";
import { cn } from "@/lib/utils";

const motionChoices: { value: Motion; label: string; help: string }[] = [
  {
    value: "lively",
    label: "Lively",
    help: "Pages fade in, and switches and menus move as you use them.",
  },
  {
    value: "subtle",
    label: "Subtle",
    help: "Faster, quieter transitions.",
  },
  {
    value: "off",
    label: "Off",
    help: "No motion at all. Reelkeeper also does this when your system asks for reduced motion.",
  },
];

const usesArtwork = new Set<BackgroundId>(["artwork", "wall", "still"]);

const orange = "#f0a04b";

type Swatch = {
  id: Theme;
  name: string;
  /** CSS backgrounds for the preview: the ground, a panel and the accent. */
  ground: string;
  panel: string;
  chip: string;
};

/**
 * Settings → General → Appearance: theme, the Custom accent, background, motion,
 * poster titles and symbols on the Queue buttons. Everything applies at once
 * and is remembered in this browser only (hooks/theme.ts), so there's no Save button.
 */
export function AppearanceCard() {
  const { appearance, update, resolved } = useAppearance();
  const custom = buildCustomTheme(appearance.customAccent, appearance.customBase);

  const swatches: Swatch[] = [
    {
      id: "system",
      name: "Match system",
      ground: "linear-gradient(135deg, #0e0f15 0 50%, #e6e1d8 50% 100%)",
      panel: "rgb(128 122 115 / 0.45)",
      chip: "#f0a04b",
    },
    ...themes.map((t) => ({
      id: t.id as Theme,
      name: t.name,
      ground: t.swatch[0],
      panel: t.swatch[1],
      chip: t.swatch[2],
    })),
    {
      id: "custom",
      name: "Custom",
      ground: appearance.customBase === "light" ? "#e6e1d8" : "#0e0f15",
      panel: appearance.customBase === "light" ? "#faf7f1" : "#2b2826",
      chip: custom.primary,
    },
  ];

  const checks = contrastChecks(custom, appearance.customBase);
  const allPass = checks.every((c) => c.pass);
  const motion = motionChoices.find((m) => m.value === appearance.motion) ?? motionChoices[0];
  const resolvedName = themes.find((t) => t.id === resolved)?.name ?? "Reelkeeper Dark";
  const accent = appearance.customAccent.toLowerCase();

  return (
    <Card className="animate-rise">
      <CardHeader className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Pick a theme, what sits behind it and how lively Reelkeeper feels. Changes apply right
            away, just for you.
          </CardDescription>
        </div>
        <Badge>Saved automatically</Badge>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3">
          {swatches.map((t) => {
            const on = appearance.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => update({ theme: t.id })}
                className={cn(
                  "cursor-pointer rounded-xl border bg-field p-2 text-left hover:border-input",
                  on && "border-ring",
                )}
              >
                <span
                  className="relative block h-16 overflow-hidden rounded-md"
                  style={{ background: t.ground }}
                  aria-hidden="true"
                >
                  <span
                    className="absolute inset-x-3 top-3 bottom-3 rounded-md border border-white/20"
                    style={{ background: t.panel }}
                  />
                  <span
                    className="absolute bottom-5 left-5 h-2 w-8 rounded-full"
                    style={{ background: t.chip }}
                  />
                </span>
                <span className="mt-2 flex items-center justify-between gap-1.5 px-0.5 text-xs/4 font-medium">
                  <span>{t.name}</span>
                  {on && (
                    <Check
                      className="animate-pop-in size-3.5 text-link"
                      strokeWidth={3}
                      aria-hidden="true"
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {appearance.theme === "system" && (
          <p className="animate-crumb-in text-sm text-muted-foreground">
            Following your computer's appearance, which is {resolved === "light" ? "light" : "dark"}{" "}
            right now, so Reelkeeper is using {resolvedName}. It switches by itself when your system
            does.
          </p>
        )}

        {appearance.theme === "custom" && (
          <div className="animate-rise flex flex-col gap-4 rounded-xl border border-input bg-field p-4">
            <AccentPicker accent={accent} onChange={(customAccent) => update({ customAccent })} />

            <div className="flex flex-wrap items-center gap-3.5">
              <span className="min-w-12 text-sm font-medium">Base</span>
              <Segmented
                label="Base"
                value={appearance.customBase}
                onChange={(customBase) => update({ customBase })}
                options={[
                  { value: "dark", label: "Dark" },
                  { value: "light", label: "Light" },
                ]}
              />
              <span className="text-sm text-muted-foreground">
                Your accent replaces the orange: buttons, links, the logo, the focus ring and the
                light of the projector beam and film reel. Reelkeeper adjusts it until every pair is
                easy to read.
              </span>
            </div>

            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
              {(
                [
                  ["Buttons", custom.primary],
                  ["Links", custom.link],
                  ["Logo", custom.logo],
                ] as const
              ).map(([name, hex], i) => (
                <div
                  key={name}
                  className="animate-rise flex items-center gap-2.5 rounded-lg border bg-card p-2"
                  style={{ animationDelay: `calc(${i * 40}ms * var(--m))` }}
                >
                  <i
                    className="size-7 flex-none rounded-md ring-1 ring-inset ring-[rgba(127,127,127,.25)]"
                    style={{ background: hex }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs/4 font-medium">{name}</div>
                    <div className="font-mono text-xs text-muted-foreground uppercase">{hex}</div>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="mb-2 text-sm font-medium">Contrast check</div>
              <ul className="flex flex-wrap gap-2">
                {checks.map((c) => (
                  <li key={c.label}>
                    <Badge variant={c.pass ? "success" : "warning"} className="px-2.5 py-1">
                      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                      {c.label} {c.ratio.toFixed(1)}:1
                      <span className="sr-only">{c.pass ? " passes" : " falls short"}</span>
                    </Badge>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-muted-foreground">
                {allPass
                  ? "Every pair meets the same contrast bar as the built-in themes."
                  : "Some pairs fall short. Reelkeeper still applies the theme, but try a deeper or brighter accent."}
              </p>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => update({ customAccent: orange })}
              >
                Reset to orange
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <label htmlFor="background" className="text-sm font-medium">
            Background
          </label>
          <select
            id="background"
            className={cn(controlClass, "block max-w-xs")}
            aria-describedby="background-help"
            disabled={resolved === "contrast"}
            value={appearance.background}
            onChange={(e) => update({ background: e.target.value as BackgroundId })}
          >
            {backgrounds.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <p id="background-help" className="text-sm text-muted-foreground">
            {resolved === "contrast"
              ? "High contrast keeps a plain black background."
              : usesArtwork.has(appearance.background)
                ? "Made from the posters and pictures in your library. A movie's or show's own page uses its own."
                : "The picture behind the panels, on every page."}
          </p>
        </div>

        <div className="space-y-2">
          <span className="text-sm font-medium">Motion</span>
          <div className="flex flex-col gap-2">
            <Segmented
              label="Motion"
              value={appearance.motion}
              onChange={(m) => update({ motion: m })}
              options={motionChoices.map(({ value, label }) => ({ value, label }))}
            />
            <p key={motion?.value} className="animate-crumb-in text-sm text-muted-foreground">
              {motion?.help}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <Switch
            id="poster-titles"
            checked={appearance.posterTitles}
            onCheckedChange={(posterTitles) => update({ posterTitles })}
            aria-describedby="poster-titles-help"
          />
          <div>
            <label htmlFor="poster-titles" className="cursor-pointer text-sm font-medium">
              Titles under posters
            </label>
            <p id="poster-titles-help" className="text-sm text-muted-foreground">
              Show each title and year below its poster in Movies and Series. Turn off for a cleaner
              grid; the poster usually shows the name anyway.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <Switch
            id="queue-symbols"
            checked={appearance.queueSymbols}
            onCheckedChange={(queueSymbols) => update({ queueSymbols })}
            aria-describedby="queue-symbols-help"
          />
          <div>
            <label htmlFor="queue-symbols" className="cursor-pointer text-sm font-medium">
              Symbols on Queue buttons
            </label>
            <p id="queue-symbols-help" className="text-sm text-muted-foreground">
              Show Retry import, Pause, Resume, Move to top and Remove on Activity → Queue as
              symbols. Turn off to show them as words.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** The accent: a suggestion, a colour from the picker, or one typed as #rrggbb. */
function AccentPicker({
  accent,
  onChange,
}: {
  accent: string;
  onChange: (accent: string) => void;
}) {
  const [text, setText] = useState(accent);
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    setText(accent);
    setWrong(false);
  }, [accent]);

  // Also clears a mistyped colour when the one picked is already in use.
  const pick = (hex: string) => {
    setText(hex);
    setWrong(false);
    onChange(hex);
  };
  const commit = () => {
    const hex = `#${text.trim().toLowerCase().replace(/^#/, "")}`;
    const ok = /^#[0-9a-f]{6}$/.test(hex);
    if (ok) pick(hex);
    else setWrong(true);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* biome-ignore lint/a11y/useSemanticElements: a plain row of round buttons, not a form fieldset */}
      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Suggested accents">
        {accentPresets.map((p) => (
          <button
            key={p.hex}
            type="button"
            aria-label={p.name}
            title={p.name}
            aria-pressed={p.hex === accent}
            onClick={() => pick(p.hex)}
            className={cn(
              "flex size-9 cursor-pointer items-center justify-center rounded-full border border-input",
              p.hex === accent && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
            )}
            style={{ background: p.hex }}
          >
            {p.hex === accent && (
              <Check className="size-[18px] text-black" strokeWidth={2.5} aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <div className="min-w-48 flex-1">
          <label htmlFor="accent-hex" className="text-sm font-medium">
            Your own colour
          </label>
          <p
            id="accent-help"
            role={wrong ? "alert" : undefined}
            className={cn("text-sm", wrong ? "text-destructive" : "text-muted-foreground")}
          >
            {wrong
              ? "Use a colour like #14b8a6: a # and six of 0-9 and a-f."
              : "A colour from the picker, or typed as #rrggbb."}
          </p>
        </div>
        <div className="flex gap-2">
          <input
            type="color"
            aria-label="Pick a colour"
            title="Pick a colour"
            value={accent}
            onChange={(e) => pick(e.target.value)}
            className="h-11 w-14 cursor-pointer rounded-lg border border-input bg-field p-1"
          />
          <Input
            id="accent-hex"
            value={text}
            spellCheck={false}
            autoComplete="off"
            className="w-32 font-mono"
            aria-invalid={wrong}
            aria-describedby="accent-help"
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
            }}
          />
        </div>
      </div>
    </div>
  );
}
