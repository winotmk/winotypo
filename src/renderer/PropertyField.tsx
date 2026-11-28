import type { ReactNode } from 'react'

export function PropertyField({
  label,
  icon,
  htmlFor,
  className = '',
  children,
}: {
  label: string
  icon: ReactNode
  htmlFor?: string
  className?: string
  children: ReactNode
}) {
  const heading = (
    <>
      <span className="property-icon" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
    </>
  )
  return (
    <div className={'property ' + className} role="group" aria-label={label}>
      {htmlFor ? (
        <label className="field-label property-label" htmlFor={htmlFor}>
          {heading}
        </label>
      ) : (
        <div className="field-label property-label">{heading}</div>
      )}
      <div className="property-value">{children}</div>
    </div>
  )
}
