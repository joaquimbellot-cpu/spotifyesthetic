import { Component, Fragment } from 'react'

// If something on screen breaks, show a short note and rebuild it a moment later,
// instead of leaving an empty black window. The ones inside the player (App.jsx)
// keep the music going; the one around the whole app is the last resort.
export class ErrorBoundary extends Component {
  state = { failed: false, round: 0 }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidCatch(err) {
    console.error('Aesthetic Player hit a problem and restarted its screen:', err)
    this.props.onError?.()
    clearTimeout(this.t)
    this.t = setTimeout(() => this.setState((s) => ({ failed: false, round: s.round + 1 })), 1200)
  }

  componentWillUnmount() { clearTimeout(this.t) }

  render() {
    if (this.state.failed) return <div className="oops" role="status">One moment…</div>
    return <Fragment key={this.state.round}>{this.props.children}</Fragment>
  }
}
