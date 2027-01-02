import { Icon } from './Icons.jsx'

// One of the buttons at the top of Aesthetic mode and the lyrics screen. Its key is in the tooltip.
export const Tool = ({ icon, name, hint, ...more }) => <button className="tool" title={hint} aria-label={name} {...more}><Icon name={icon} /><span>{name}</span></button>
