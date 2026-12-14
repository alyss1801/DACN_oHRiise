import Image from "next/image";

export function BrandPageDivider() {
  return (
    <div className="brand-wordmark">
      <Image
        src="/ohriise-wordmark@full.png"
        alt="oHRiise"
        width={180}
        height={48}
        unoptimized
      />
    </div>
  );
}
