export const LoadingState = () => (
  <div
    aria-label="Loading workspace"
    className="w-full space-y-4 p-2"
    role="status"
  >
    <p className="sr-only">Loading workspace</p>
    <div className="bg-muted h-24 animate-pulse rounded-2xl motion-reduce:animate-none" />
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {["one", "two", "three", "four", "five", "six"].map((item) => (
        <div className="bg-muted space-y-3 rounded-2xl p-4" key={item}>
          <div className="bg-background h-4 w-2/5 rounded-xl" />
          <div className="bg-background h-8 w-3/5 rounded-xl" />
          <div className="bg-background h-3 w-full rounded-xl" />
          <div className="bg-background h-3 w-4/5 rounded-xl" />
        </div>
      ))}
    </div>
  </div>
);
