import { cn } from "@/lib/utils";

export function CourseItemBanner({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative block aspect-video w-full overflow-hidden rounded-md bg-slate-100 bg-cover bg-center",
        className,
      )}
      style={{
        backgroundImage:
          'url("https://media.rhhealthcaresimulation.com/public/website-image/content-banner.png")',
      }}
    >
      <span className="absolute inset-0 flex items-center justify-center overflow-y-auto p-4 text-center">
        <span className="max-w-full rounded bg-white/85 px-3 py-2 text-sm font-semibold break-words whitespace-normal text-slate-900">
          {title.trim() || "Untitled"}
        </span>
      </span>
    </span>
  );
}
