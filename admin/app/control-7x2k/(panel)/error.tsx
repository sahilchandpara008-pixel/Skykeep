'use client';

// Shown instead of a blank screen when a page fails to load.
export default function PanelError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" className="error-alert rounded-2xl border border-line bg-white p-5 shadow-sm">
      <h1 className="text-xl font-semibold text-ink">This page could not load</h1>
      <p className="my-4 text-sm leading-6 text-muted">
        Try again. If this keeps happening, check your connection and that your account still has admin access.
      </p>
      <button className="btn-primary" onClick={reset}>Try again</button>
    </section>
  );
}
