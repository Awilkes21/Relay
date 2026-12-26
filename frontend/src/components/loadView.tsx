import { useEffect, useState, type ComponentType } from "react";

// Keep route chunks separate, but mount as soon as the import resolves. A fresh
// Suspense fallback can otherwise delay the mount (and its data requests).
export function loadView<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>) {
  let loaded: ComponentType<Props> | undefined;
  return function Route(props: Props) {
    const [View, setView] = useState(() => loaded);
    const [failure, setFailure] = useState<Error | null>(null);

    useEffect(() => {
      if (View) return;
      let active = true;
      load().then(module => {
        loaded = module.default;
        if (active) setView(() => module.default);
      }, error => {
        if (active) setFailure(error instanceof Error ? error : new Error(String(error)));
      });
      return () => { active = false; };
    }, [View]);

    if (failure) throw failure;
    return View ? <View {...props} /> : <div className="route-loading" role="status">Opening workspace...</div>;
  };
}
