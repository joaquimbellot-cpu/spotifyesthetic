import { Component, Fragment } from 'react'

// If something on screen breaks, show a short note and rebuild the player a
// moment later, instead of leaving an empty black window. The music keeps going.
export class ErrorBoundary extends Component {
  state = { failed: false, round: 0 }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidCatch(err) {
    console.error('Aesthetic Player hit a problem and restarted its screen:', err)
    clearTimeout(this.t)
    this.t = setTimeout(() => this.setState((s) => ({ failed: false, round: s.round + 1 })), 1200)
  }

  componentWillUnmount() { clearTimeout(this.t) }

  render() {
    if (this.state.failed) return <div className="oops" role="status">One moment…</div>
    return <Fragment key={this.state.round}>{this.props.children}</Fragment>
  }
}
