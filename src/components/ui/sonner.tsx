import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:rounded-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          success: "group-[.toaster]:border-l-[3px] group-[.toaster]:border-l-c-emerald",
          info: "group-[.toaster]:border-l-[3px] group-[.toaster]:border-l-c-indigo",
          warning: "group-[.toaster]:border-l-[3px] group-[.toaster]:border-l-c-amber",
          error: "group-[.toaster]:border-l-[3px] group-[.toaster]:border-l-c-rose",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
