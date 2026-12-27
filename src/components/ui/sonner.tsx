import { Toaster as Sonner } from "sonner";
import { AlertTriangle, Check, CircleAlert, CircleHelp, Loader2 } from "@/components/icons";
import { ToastIcon } from "@/components/toast-pig";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      icons={{
        success: <ToastIcon><Check /></ToastIcon>,
        error: <ToastIcon><CircleAlert /></ToastIcon>,
        warning: <ToastIcon><AlertTriangle /></ToastIcon>,
        info: <ToastIcon><CircleHelp /></ToastIcon>,
        loading: <ToastIcon><Loader2 className="animate-spin" /></ToastIcon>,
      }}
      toastOptions={{
        classNames: {
          toast: "group toast mc-toast",
          title: "font-pixel text-base leading-tight",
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
