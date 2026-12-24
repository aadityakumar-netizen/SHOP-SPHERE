import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AccountForm, AuthPageFrame } from '../components/AccountUI';
import { accountReturnPath } from '../utils/accountPresentation';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  return <AuthPageFrame alternate={<p>New to ShopSphere? <Link to="/register" state={location.state}>Create your account</Link></p>}>
    <AccountForm onSubmit={({email,password},signal) => login(email,password,{signal})} onSuccess={() => navigate(accountReturnPath(location.state?.from), {replace:true})}/>
  </AuthPageFrame>;
}
