import { Route, Routes } from 'react-router-dom'

import { AuthProvider } from './auth/AuthProvider'
import { PublicOnly, RequireAuth } from './auth/guards'
import { OnboardingProvider } from './onboarding/OnboardingProvider'
import { OnboardingIndex, RequireReady, StepGate } from './onboarding/guards'
import { StopProvider } from './stop/StopProvider'
import { RequireNotStopped } from './stop/guards'
import { AppShell } from './shell/AppShell'
import { Checkin } from './routes/Checkin'
import { DesignSystem } from './routes/DesignSystem'
import { LogIn } from './routes/LogIn'
import { NotFound } from './routes/NotFound'
import { Plan } from './routes/Plan'
import { Profile } from './routes/Profile'
import { Progress } from './routes/Progress'
import { Session } from './routes/Session'
import { SignUp } from './routes/SignUp'
import { StopScreen } from './routes/Stop'
import { Today } from './routes/Today'
import { Welcome } from './routes/Welcome'
import { Wrapup } from './routes/Wrapup'
import { ConsentStep } from './routes/onboarding/ConsentStep'
import { HealthStep } from './routes/onboarding/HealthStep'
import { InterestsStep } from './routes/onboarding/InterestsStep'
import { RoutineStep } from './routes/onboarding/RoutineStep'

export function App() {
  return (
    <AuthProvider>
      <OnboardingProvider>
        <StopProvider>
          <AppShell>
            <Routes>
              <Route path="/" element={<Welcome />} />
              <Route
                path="/signup"
                element={
                  <PublicOnly>
                    <SignUp />
                  </PublicOnly>
                }
              />
              <Route
                path="/login"
                element={
                  <PublicOnly>
                    <LogIn />
                  </PublicOnly>
                }
              />
              <Route
                path="/onboarding"
                element={
                  <RequireAuth>
                    <OnboardingIndex />
                  </RequireAuth>
                }
              />
              <Route
                path="/onboarding/health"
                element={
                  <RequireAuth>
                    <StepGate step={1}>
                      <HealthStep />
                    </StepGate>
                  </RequireAuth>
                }
              />
              <Route
                path="/onboarding/interests"
                element={
                  <RequireAuth>
                    <StepGate step={2}>
                      <InterestsStep />
                    </StepGate>
                  </RequireAuth>
                }
              />
              <Route
                path="/onboarding/routine"
                element={
                  <RequireAuth>
                    <StepGate step={3}>
                      <RoutineStep />
                    </StepGate>
                  </RequireAuth>
                }
              />
              <Route
                path="/onboarding/consent"
                element={
                  <RequireAuth>
                    <StepGate step={4}>
                      <ConsentStep />
                    </StepGate>
                  </RequireAuth>
                }
              />
              <Route
                path="/today"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <RequireNotStopped>
                        <Today />
                      </RequireNotStopped>
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route
                path="/checkin"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <Checkin />
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route
                path="/stop"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <StopScreen />
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route
                path="/plan"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <RequireNotStopped>
                        <Plan />
                      </RequireNotStopped>
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route
                path="/session/:blockId"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <RequireNotStopped>
                        <Session />
                      </RequireNotStopped>
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route
                path="/wrapup"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <RequireNotStopped>
                        <Wrapup />
                      </RequireNotStopped>
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route
                path="/progress"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <RequireNotStopped>
                        <Progress />
                      </RequireNotStopped>
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route
                path="/profile"
                element={
                  <RequireAuth>
                    <RequireReady>
                      <Profile />
                    </RequireReady>
                  </RequireAuth>
                }
              />
              <Route path="/design" element={<DesignSystem />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </AppShell>
        </StopProvider>
      </OnboardingProvider>
    </AuthProvider>
  )
}
