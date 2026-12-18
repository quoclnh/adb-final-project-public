export function Town() {
  return <div className="town" aria-hidden="true">
    <div className="sun"/>
    <div className="cloud"/>
    <div className="cloud second"/>
    <div className="hill"/>
    <div className="hill two"/>
    <div className="ground"/>
    <div className="building left">{Array.from({length: 9}, (_, i) => <i key={i}/>)}</div>
    <div className="building right">{Array.from({length: 6}, (_, i) => <i key={i}/>)}</div>
    <div className="clinic"><b>✚</b><div className="awning"/><div className="door"/></div>
    <div className="tree"/>
    <div className="tree small"/>
    <div className="van"><i/><b>✚</b></div>
  </div>
}
