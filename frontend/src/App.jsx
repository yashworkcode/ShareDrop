import { Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute, PublicOnlyRoute, AppShell } from './components/Layout';
import { TransferProvider } from './context/TransferContext';
import { ThemeProvider } from './context/ThemeContext';
import LoginPage from './pages/Login';
import RegisterPage from './pages/Register';
import HomePage from './pages/Home';
import FindPeoplePage from './pages/FindPeople';
import ProfilePage from './pages/Profile';
import TransferModal from './components/TransferModal';

export default function App() {
  return (
    <ThemeProvider>
      <TransferProvider>
        <Routes>
          <Route element={<PublicOnlyRoute />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/people" element={<FindPeoplePage />} />
              <Route path="/profile" element={<ProfilePage />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <TransferModal />
      </TransferProvider>
    </ThemeProvider>
  );
}
