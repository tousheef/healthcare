interface BrandLogoProps {
  variant?: 'full' | 'compact';
  inverted?: boolean;
  className?: string;
}

const LOGO_SRC = '/assets/aistudio/LOGO_02_6852f84c.jpg';

export function BrandLogo({
  variant = 'full',
  inverted = false,
  className = '',
}: BrandLogoProps) {
  if (variant === 'compact') {
    return (
      <div
        className={`flex items-center justify-center w-full bg-white hs-keep-white rounded-xl overflow-hidden transition-all duration-300 hover:scale-[1.01] hover:shadow-md ring-2 ring-teal-700/10 ${
          inverted ? 'px-2.5 py-2 border border-white/15 shadow-xs' : 'px-1.5 py-1.5'
        } ${className}`}
      >
        <img
          src={LOGO_SRC}
          alt="Healthcare Solutions — Connecting Healthcare. Creating Solutions."
          className="w-full h-auto max-h-[92px] object-contain object-center block select-none"
        />
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center bg-white hs-keep-white rounded-xl transition-all duration-300 hover:scale-[1.01] hover:shadow-md ring-2 ring-teal-700/10 ${
        inverted ? 'p-3 border border-white/15 shadow-xs' : 'py-1 pr-2'
      } ${className}`}
    >
      <img
        src={LOGO_SRC}
        alt="Healthcare Solutions — Connecting Healthcare. Creating Solutions."
        className="h-20 sm:h-24 md:h-28 w-auto max-w-full object-contain object-left block select-none"
      />
    </div>
  );
}
