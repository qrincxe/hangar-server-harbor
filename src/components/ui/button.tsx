import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { Tip } from "@/components/tip";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium cursor-pointer transition-[color,background-color,border-color,box-shadow,transform] duration-200 active:scale-[0.97] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "btn-gloss text-primary-foreground hover:brightness-110",
        destructive: "bg-destructive text-destructive-foreground gloss-edge hover:bg-destructive/90",
        "power-start": "power-control [--power-tone:var(--primary)]",
        "power-restart": "power-control [--power-tone:var(--info)]",
        "power-stop": "power-control [--power-tone:var(--warning)]",
        "power-kill": "power-control [--power-tone:var(--destructive)]",
        outline:
          "border border-input bg-surface gloss-edge backdrop-blur-md hover:border-foreground/20 hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground gloss-edge hover:bg-accent",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        xs: "h-6 gap-1 rounded-md px-2 text-xs [&_svg]:size-3",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-10 rounded-md px-8",
        icon: "h-9 w-9",
        "icon-xs": "h-6 w-6 [&_svg]:size-3",
        "icon-sm": "h-8 w-8",
        "icon-lg": "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Hint shown on hover. Icon-only buttons fall back to their aria-label. */
  tip?: React.ReactNode;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, tip, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    const hint = tip ?? (size?.startsWith("icon") ? props["aria-label"] : undefined);
    const button = (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
    return hint ? <Tip label={hint}>{button}</Tip> : button;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
