import { useAuth } from './auth/useAuth'
import AuthForm from './components/AuthForm'
import {lazy,Suspense} from 'react'
import ScreenBoundary from './components/ScreenBoundary'
const Journal=lazy(()=>import('./journal/Journal'))
import { PreferencesProvider } from './preferences/PreferencesContext'
import { EquipmentProvider } from './equipment/EquipmentContext'
import './journal/journal.css'

export default function App() {
  const { loading, user } = useAuth()
  if (loading) return <main className="auth-screen"><p role="status">로그인 확인 중...</p></main>
  if (!user) return <AuthForm />
  return <ScreenBoundary key={user.id}><Suspense fallback={<main className="auth-screen"><p role="status">기록 화면 불러오는 중...</p></main>}><PreferencesProvider key={user.id} userId={user.id}><EquipmentProvider key={user.id} userId={user.id}><Journal key={user.id} /></EquipmentProvider></PreferencesProvider></Suspense></ScreenBoundary>
}
