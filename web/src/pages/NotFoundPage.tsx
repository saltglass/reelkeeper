import { Link } from "@tanstack/react-router";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <Compass className="mb-2 size-12 text-link" aria-hidden="true" />
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">This page doesn't exist (yet).</p>
      <Button asChild variant="outline" className="mt-2">
        <Link to="/">Go to Reelkeeper</Link>
      </Button>
    </div>
  );
}
