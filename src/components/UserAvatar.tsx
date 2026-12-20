import { useState } from 'react';

interface UserAvatarProps {
  name: string;
  src?: string;
  sizeClass?: string;
  bordered?: boolean;
}

export function UserAvatar({
  name,
  src,
  sizeClass = 'w-7 h-7',
  bordered = false,
}: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = src && src.trim().length > 0 ? src : '';
  const initials = (name || 'SB')
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (!resolvedSrc || failed) {
    return (
      <span
        aria-label={name}
        className={`${sizeClass} rounded-full bg-primary-soft text-on-primary-soft inline-flex items-center justify-center font-semibold text-label-sm shrink-0 ${
          bordered ? 'border border-outline' : ''
        }`}
      >
        {initials}
      </span>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-full object-cover shrink-0 ${
        bordered ? 'border border-outline' : ''
      }`}
    />
  );
}
