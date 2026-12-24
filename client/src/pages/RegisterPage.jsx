import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AccountForm, AuthPageFrame } from '../components/AccountUI';
import { accountReturnPath } from '../utils/accountPresentation';

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  return <AuthPageFrame registering alternate={<p>Already have an account? <Link to="/login" state={location.state}>Sign in</Link></p>}>
    <AccountForm registering onSubmit={({name,email,password},signal) => register(name,email,password,{signal})} onSuccess={() => navigate(accountReturnPath(location.state?.from), {replace:true})}/>
  </AuthPageFrame>;
}
