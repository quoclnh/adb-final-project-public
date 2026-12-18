import { CalendarDays, CalendarPlus, CarFront, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

type Props = {
  town: ReactNode
  nextAppointment: ReactNode
  firstLabel: ReactNode
  onOpenAppointment: () => void
  onDispatch: () => void
  onBook: () => void
  onAppointments: () => void
  upcomingVisits: ReactNode
  pickupHistory: ReactNode
  onPickupDispatch: () => void
}

export function AdminDashboard(props: Props) {
  return <>
    <section className="hero">
      {props.town}
      <div className="heroText">
        <span className="heroLabel"><CalendarDays size={15}/>NEXT APPOINTMENT</span>
        {props.nextAppointment}
        <div className="heroMeta">{props.firstLabel}</div>
        <button className="heroLink" onClick={props.onOpenAppointment}>View appointment <ChevronRight size={15}/></button>
      </div>
    </section>
    <div className="sectionTitle"><h2>Quick actions</h2></div>
    <div className="quick">
      {[
        [CarFront, 'Pickup dispatch', 'Review assigned vehicles', props.onDispatch],
        [CalendarPlus, 'Book a visit', 'Reserve a time slot', props.onBook],
        [CalendarDays, 'Visit schedule', 'Review appointments', props.onAppointments],
      ].map(([Icon, title, sub, fn]: any) =>
        <button key={title} className="quickCard" onClick={fn}>
          <div className="tileIcon"><Icon size={23}/></div><strong>{title}</strong><small>{sub}</small><ChevronRight className="edge" size={16}/>
        </button>)}
    </div>
    <div className="lower">
      <section className="panel"><div className="panelTitle"><h2>Upcoming visits</h2><button onClick={props.onAppointments}>View all</button></div>{props.upcomingVisits}</section>
      <section className="panel"><div className="panelTitle"><h2>Recent records</h2><button onClick={props.onPickupDispatch}>View all</button></div>{props.pickupHistory}</section>
    </div>
  </>
}
