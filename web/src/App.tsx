import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, ProtectedRoute } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AdminPage } from './pages/AdminPage';
import { DisputesPage } from './pages/DisputesPage';
import { HomePage } from './pages/HomePage';
import { OfficerPage } from './pages/OfficerPage';
import { PayPage } from './pages/PayPage';
import { StaffLoginPage } from './pages/StaffLoginPage';
import { TariffsPage } from './pages/TariffsPage';
import { VerifyPage } from './pages/VerifyPage';

export const App: React.FC = () => {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Layout>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/tariffs" element={<TariffsPage />} />
              <Route path="/pay" element={<PayPage />} />
              <Route path="/verify" element={<VerifyPage />} />
              <Route path="/disputes" element={<DisputesPage />} />
              <Route path="/staff/login" element={<StaffLoginPage />} />
              <Route
                path="/officer"
                element={
                  <ProtectedRoute allowedRoles={['OFFICER']}>
                    <OfficerPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'AUDITOR']}>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Layout>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
};

export default App;
