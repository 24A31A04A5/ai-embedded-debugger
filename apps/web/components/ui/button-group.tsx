import * as React from "react";

import { cn } from "@/lib/utils";

type ButtonGroupProps = React.ComponentProps<"div"> & {
  orientation?: "horizontal" | "vertical";
};

function ButtonGroup({
  className,
  orientation = "horizontal",
  ...props
}: ButtonGroupProps) {
  return (
    <div
      role="group"
      data-slot="button-group"
      data-orientation={orientation}
      className={cn(
        "inline-flex items-center [&>button]:rounded-none [&>button:first-child]:rounded-l-md [&>button:last-child]:rounded-r-md [&>button:not(:first-child)]:-ml-px",
        orientation === "vertical" &&
          "flex-col [&>button]:w-full [&>button]:rounded-none [&>button:first-child]:rounded-t-md [&>button:first-child]:rounded-b-none [&>button:last-child]:rounded-b-md [&>button:last-child]:rounded-t-none [&>button:not(:first-child)]:-mt-px [&>button:not(:first-child)]:-ml-0",
        className
      )}
      {...props}
    />
  );
}

export { ButtonGroup };
