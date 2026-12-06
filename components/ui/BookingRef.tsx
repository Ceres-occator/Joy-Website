type BookingRefProps = {
  code?: string | null;
  size?: 'sm' | 'lg';
  label?: string;
  className?: string;
};

/** Booking reference shown as a small ticket stub, e.g. "Ref ┆ JOY-123456". */
export default function BookingRef({ code, size = 'sm', label = 'Ref', className = '' }: BookingRefProps) {
  const value = code ? (code.startsWith('#') ? code.slice(1) : code) : '';
  return (
    <span className={`booking-ref ${size === 'lg' ? 'booking-ref--lg' : ''} ${className}`.trim()}>
      <span className="booking-ref__label">{label}</span>
      <span className="booking-ref__code">{value || '······'}</span>
    </span>
  );
}
