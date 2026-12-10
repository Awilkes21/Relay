type LoadingSkeletonProps = {
  label: string;
  metricCount?: number;
};

function LoadingSkeleton({ label, metricCount = 5 }: LoadingSkeletonProps) {
  return (
    <div className="loading-skeleton-stack" role="status" aria-label={label}>
      <span
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: "hidden",
          clipPath: "inset(50%)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        {label}
      </span>
      <section className="skeleton-panel" aria-hidden="true">
        <div className="skeleton-line skeleton-line--title" />
        <div className="skeleton-metric-grid">
          {Array.from({ length: metricCount }, (_unused, index) => (
            <div className="skeleton-metric" key={index}>
              <div className="skeleton-line" />
              <div className="skeleton-line skeleton-line--short" />
            </div>
          ))}
        </div>
      </section>
      <section className="skeleton-panel skeleton-panel--chart" aria-hidden="true">
        <div className="skeleton-line skeleton-line--title" />
        <div className="skeleton-chart" />
      </section>
    </div>
  );
}

export default LoadingSkeleton;
