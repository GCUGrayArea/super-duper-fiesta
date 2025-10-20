import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import { useAppDispatch } from '../store/hooks';
import { authStart, authSuccess, authFailure } from '../store/authSlice';
import { signInWithEmail } from '../firebase/auth';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { Box, Card, CardContent, CardHeader, TextField, Button, Typography, Link as MLink } from '@mui/material';

interface LoginFormData {
  email: string;
  password: string;
}

/**
 * Login page for existing users
 */
export const LoginPage: React.FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>();

  const onSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    dispatch(authStart());

    try {
      const user = await signInWithEmail(data.email, data.password);
      dispatch(authSuccess(user));
      toast.success('Welcome back!');
      navigate('/canvas');
    } catch (error: any) {
      const errorMessage = error?.message || 'Login failed. Please try again.';
      dispatch(authFailure(errorMessage));
      toast.error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  // Simple email validation - flexible but must have @ and characters on both sides
  const validateEmail = (email: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+$/;
    return emailRegex.test(email) || 'Please enter a valid email address';
  };

  return (
    <>
      <Box display="flex" alignItems="center" justifyContent="center" minHeight="100vh" sx={{ p: 2 }}>
        <Card sx={{ width: '100%', maxWidth: 420 }} variant="outlined">
          <CardHeader title="Sign in to Collab Canvas" subheader="Collaborate in real-time on a shared canvas" />
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)}>
              <Box display="flex" flexDirection="column" gap={2}>
                <TextField
                  id="email"
                  type="email"
                  label="Email address"
                  autoComplete="email"
                  size="small"
                  error={!!errors.email}
                  helperText={errors.email?.message}
                  {...register('email', { required: 'Email is required', validate: validateEmail })}
                />
                <TextField
                  id="password"
                  type="password"
                  label="Password"
                  autoComplete="current-password"
                  size="small"
                  error={!!errors.password}
                  helperText={errors.password?.message}
                  {...register('password', { required: 'Password is required' })}
                />
                <Button type="submit" variant="contained" disabled={isLoading}>
                  {isLoading ? 'Signing in...' : 'Sign in'}
                </Button>
                <Typography variant="body2" align="center">
                  <MLink component={Link} to="/signup">Don't have an account? Sign up</MLink>
                </Typography>
              </Box>
            </form>
          </CardContent>
        </Card>
      </Box>
      <LoadingOverlay isVisible={isLoading} message="Signing in..." />
      <Toaster position="top-right" />
    </>
  );
};
