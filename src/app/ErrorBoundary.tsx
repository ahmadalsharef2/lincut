import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  /** Shown in the fallback, e.g. "Timeline". */
  name: string
  children: ReactNode
}
interface State { error: Error | null }

/** Keeps one crashing panel from blanking the whole window; offers a retry. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[lincut] ${this.props.name} crashed`, error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="lc-crash" role="alert">
        <div className="lc-crash__title">{this.props.name} hit an error</div>
        <div className="lc-crash__msg">{error.message}</div>
        <button type="button" className="lc-btn lc-btn--secondary lc-btn--sm" onClick={() => this.setState({ error: null })}>
          Reload panel
        </button>
      </div>
    )
  }
}
