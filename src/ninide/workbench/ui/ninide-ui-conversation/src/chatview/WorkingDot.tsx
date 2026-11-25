 











export function WorkingDot({ size = 10 }: { size?: number }) {
  return (
    <span
      className="working-dot"
      data-testid="working-dot"
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      <span className="working-dot__halo" />
      <span className="working-dot__core" />
    </span>
  );
}
