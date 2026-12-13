import * as React from "react";

import { cn } from "@/lib/utils";

function InputGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group"
      className={cn("relative flex w-full items-center", className)}
      {...props}
    />
  );
}

function InputGroupAddon({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="input-group-addon"
      className={cn(
        "pointer-events-none absolute left-2.5 flex items-center text-muted-foreground [&_svg]:size-4",
        className
      )}
      {...props}
    />
  );
}

export { InputGroup, InputGroupAddon };
