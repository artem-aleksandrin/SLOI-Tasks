export default function Logo({ compact = false }) {
  return (
    <div className={`brand-lockup${compact ? ' brand-lockup--compact' : ''}`} aria-label="SLOI Studio">
      <svg className="brand-mark" viewBox="0 0 42 42" fill="none" aria-hidden="true">
        <path d="M5 10.5 18 5l19 5.5-13 5L5 10.5Z" fill="currentColor" />
        <path d="m5 17 13 5.1 19-5.1v7L24 29l-19-5v-7Z" fill="currentColor" opacity=".77" />
        <path d="m5 28 13 5 19-5v4L24 37l-19-5v-4Z" fill="currentColor" opacity=".52" />
      </svg>
      {!compact && (
        <span className="brand-wordmark">
          <strong>SLOI</strong>
          <span>STUDIO</span>
        </span>
      )}
    </div>
  )
}
