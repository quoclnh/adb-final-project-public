import { CalendarDays, CarFront, ChevronRight, HeartPulse, Video } from 'lucide-react'
import type { ReactNode } from 'react'

type Props = {
  town: ReactNode
  nextAppointment: ReactNode
  firstLabel: ReactNode
  onOpenAppointment: () => void
  onBookPickup: () => void
  onBookOnline: () => void
  onHealth: () => void
  onAppointments: () => void
  upcomingVisits: ReactNode
  recentRecords: ReactNode
  onMedicalRecords: () => void
}

export function PatientDashboard(props: Props) {
  return <>
    <section className="hero">
      {props.town}
      <div className="heroText">
        <span className="heroLabel"><CalendarDays size={15}/>NEXT APPOINTMENT</span>
        {props.nextAppointment}
        <div className="heroMeta">{props.firstLabel}</div>
        {props.onOpenAppointment && <button className="heroLink" onClick={props.onOpenAppointment}>View appointment <ChevronRight size={15}/></button>}
      </div>
    </section>
    <div className="sectionTitle"><h2>Quick actions</h2></div>
    <div className="quick">
      {[
        [CarFront, 'Clinic pickup', 'Arrange a ride to your clinic', props.onBookPickup],
        [Video, 'Online consultation', 'Schedule a remote visit', props.onBookOnline],
        [HeartPulse, 'My health', 'View conditions and treatments', props.onHealth],
      ].map(([Icon, title, sub, fn]: any) =>
        <button key={title} className="quickCard" onClick={fn}>
          <div className="tileIcon"><Icon size={23}/></div>
          <strong>{title}</strong><small>{sub}</small><ChevronRight className="edge" size={16}/>
        </button>)}
    </div>
    <div className="lower">
      <section className="panel">
        <div className="panelTitle"><h2>Upcoming visits</h2><button onClick={props.onAppointments}>View all</button></div>
        {props.upcomingVisits}
      </section>
      <section className="panel">
        <div className="panelTitle"><h2>Recent records</h2><button onClick={props.onMedicalRecords}>View all</button></div>
        {props.recentRecords}
      </section>
    </div>
  </>
}
