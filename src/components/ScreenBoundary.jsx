import {Component} from 'react'
export default class ScreenBoundary extends Component {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){
    return this.state.failed ? this.props.fallback ?? <main className="auth-screen"><div role="alert"><p>화면을 불러오지 못했습니다. 입력 중이던 내용은 저장되지 않았을 수 있습니다.</p><button type="button" onClick={()=>window.location.reload()}>새로고침</button></div></main> : this.props.children
  }
}
