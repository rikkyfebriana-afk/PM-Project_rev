export default function LoadingProjectDetail() {
  return (
    <div
      className="mx-auto max-w-[1700px] space-y-5 p-4 md:p-7"
      aria-label="Memuat detail proyek"
    >
      <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      <div className="h-14 animate-pulse rounded bg-slate-200" />
      <div className="h-80 animate-pulse rounded-xl bg-slate-200" />
    </div>
  );
}
