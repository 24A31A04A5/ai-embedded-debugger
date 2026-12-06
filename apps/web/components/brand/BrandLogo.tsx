import Image from "next/image";

import { cn } from "@/lib/utils";

interface BrandLogoProps {
  className?: string;
  priority?: boolean;
  sizes?: string;
}

export function BrandLogo({
  className,
  priority = false,
  sizes = "48px",
}: BrandLogoProps) {
  return (
    <>
      <Image
        src="/brand/embediq-light.png"
        alt=""
        aria-hidden="true"
        width={768}
        height={768}
        priority={priority}
        sizes={sizes}
        className={cn("embediq-logo-light", className)}
      />
      <Image
        src="/brand/embediq-dark.png"
        alt=""
        aria-hidden="true"
        width={768}
        height={768}
        priority={priority}
        sizes={sizes}
        className={cn("embediq-logo-dark", className)}
      />
    </>
  );
}
