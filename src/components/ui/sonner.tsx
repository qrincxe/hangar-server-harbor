import { Toaster as Sonner } from "sonner";
import { AlertTriangle, Check, CircleAlert, CircleHelp, Loader2 } from "@/components/icons";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      icons={{
        success: <Check />,
        error: <CircleAlert />,
        warning: <AlertTriangle />,
        info: <CircleHelp />,
        loading: <Loader2 className="animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast: "group toast mc-toast",
          title: "font-medium",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
