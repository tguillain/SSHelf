import type { ReactNode } from 'react';
import { Icon } from './Icon';

type SelectFieldProps = {
  id?: string;
  label?: string;
  className?: string;
  value: string;
  onChange: (value: string) => void;
  /** Sizes the field to this text rather than to the longest option. */
  sizeTo?: string;
  children: ReactNode;
};

export const SelectField = ({ id, label, className, value, onChange, sizeTo, children }: SelectFieldProps) => (
  <span className={`select${sizeTo === undefined ? '' : ' select--fit'}${className ? ` ${className}` : ''}`}>
    {sizeTo !== undefined && (
      <span className="select__sizer" aria-hidden="true">
        {sizeTo}
      </span>
    )}
    <select id={id} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {children}
    </select>
    <Icon name="upDown" size={14} />
  </span>
);
