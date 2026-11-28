import type { ButtonHTMLAttributes } from "react";
import { Icon } from "@/components/ui/Icon";

export function Button({
  children,
  variant = "primary",
  icon,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  icon?: string;
}) {
  return (
    <button type={type} className={`button ${variant}`} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
