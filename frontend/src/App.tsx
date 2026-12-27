import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Layout } from './components/Layout';
import { ContractFormPage } from './pages/ContractFormPage';
import { ContractsPage } from './pages/ContractsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { TwoFactorSetupPage } from './pages/TwoFactorSetupPage';
import { UsersPage } from './pages/UsersPage';

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <p role="status" className="p-6 text-muted">Ładowanie…</p>;
  if (!user) return <Navigate to="/login" replace />;
  return user.mfaSetupRequired ? <TwoFactorSetupPage /> : <Layout />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protected />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/contracts" element={<ContractsPage />} />
        <Route path="/contracts/new" element={<ContractFormPage />} />
        <Route path="/contracts/:id" element={<ContractFormPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/users" element={<UsersPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
