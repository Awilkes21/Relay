import { Component, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  scope: "view" | "answer";
};

export default class ResearchLoadBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    const isAnswer = this.props.scope === "answer";
    return (
      <div className={isAnswer ? "research-load-error" : "research-load-error research-load-error--view"}>
        <div role="alert">
          <strong>{isAnswer ? "Answer chart could not load" : "Research view could not load"}</strong>
          <p>{isAnswer ? "Reload Relay to try again. Your saved research will still be here." : "Reload Relay to try this link again, or open another view."}</p>
        </div>
        <button className="secondary-button" type="button" onClick={() => window.location.reload()}>
          Reload Relay
        </button>
      </div>
    );
  }
}
