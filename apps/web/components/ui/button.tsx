import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer active:scale-[0.98] hover:translate-y-[-1px] motion-reduce:hover:translate-y-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-md hover:bg-primary/90 hover:shadow-lg",
        destructive:
          "bg-destructive text-white shadow-md hover:bg-destructive/90 hover:shadow-lg",
        outline:
          "border border-input/60 bg-card/50 backdrop-blur-sm shadow-sm hover:bg-accent/50 hover:text-accent-foreground hover:shadow-md",
        secondary:
          "bg-secondary text-secondary-foreground shadow-md hover:bg-secondary/80 hover:shadow-lg",
        ghost: "hover:bg-accent/60 hover:text-accent-foreground hover:shadow-sm",
        link: "text-primary underline-offset-4 hover:underline",
        ai: "bg-gradient-to-r from-[var(--accent-purple)] to-[var(--accent-indigo)] text-primary-foreground shadow-md hover:brightness-110 hover:shadow-lg border border-border",
        "ai-outline":
          "border border-border bg-muted text-foreground hover:bg-accent hover:shadow-md",
        "ai-glow":
          "bg-gradient-to-r from-[var(--accent-purple)] to-[var(--accent-indigo)] text-primary-foreground shadow-xl hover:brightness-110 hover:shadow-2xl border border-border",
        glass:
          "glass-panel text-foreground hover:bg-white/5 hover:shadow-md shadow-sm",
        neon: "bg-[var(--accent-purple)] text-primary-foreground shadow-sm hover:shadow-md hover:bg-[var(--accent-purple)]/90",
        success:
          "bg-[oklch(0.65_0.19_145/0.4)] text-[var(--color-success-green)] shadow-md hover:bg-[oklch(0.65_0.19_145/0.5)] hover:shadow-lg",
      },
      size: {
        default: "h-10 px-5 py-2.5",
        sm: "h-9 rounded-lg px-4 text-xs font-medium",
        lg: "h-11 rounded-xl px-8 text-base font-semibold",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
