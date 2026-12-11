import left from '../assets/icons/chevron-left.svg'
import right from '../assets/icons/chevron-right.svg'
import back from '../assets/icons/arrow-left.svg'
import plus from '../assets/icons/plus.svg'
const icons={left,right,back,plus}
export default function Icon({name}) {
  return <span className="ui-icon" aria-hidden="true" style={{'--icon-image':'url("'+icons[name]+'")'}}/>
}
