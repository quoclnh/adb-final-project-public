import LiveMap from './LiveMap'
import DemoControl from '../DemoControl'

export const metadata = { title: 'Careway | Live dispatch demo' }

// The demo clock drives only this simulation, so it is shown only here.
// The rest of Careway runs on the real time in Taipei.
export default function DemoPage() {
  return <>
    <LiveMap />
    <DemoControl />
  </>
}
