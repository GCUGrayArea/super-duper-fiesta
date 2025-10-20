import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import { useAppDispatch } from '../store/hooks';
import { authStart, authSuccess, authFailure } from '../store/authSlice';
import { signUpWithEmail } from '../firebase/auth';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { Box, Card, CardContent, CardHeader, TextField, Button, Typography, Link as MLink } from '@mui/material';

interface SignupFormData {
  email: string;
  password: string;
  displayName?: string;
}

/**
 * Signup page for new users
 */
export const SignupPage: React.FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignupFormData>();

  const onSubmit = async (data: SignupFormData) => {
    setIsLoading(true);
    dispatch(authStart());

    try {
      const user = await signUpWithEmail(
        data.email, 
        data.password, 
        data.displayName?.trim() || undefined
      );
      dispatch(authSuccess(user));
      toast.success('Account created successfully!');
      navigate('/canvas');
    } catch (error: any) {
      const errorMessage = error?.message || 'Signup failed. Please try again.';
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
          <CardHeader title="Create your Collab Canvas account" subheader="Join others in real-time collaboration" />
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
                  autoComplete="new-password"
                  size="small"
                  error={!!errors.password}
                  helperText={errors.password?.message}
                  {...register('password', { required: 'Password is required' })}
                />
                <TextField
                  id="displayName"
                  type="text"
                  label="Display Name (optional)"
                  autoComplete="name"
                  size="small"
                  {...register('displayName')}
                  helperText="If blank, your email will be used as your display name."
                />
                <Button type="submit" variant="contained" disabled={isLoading}>
                  {isLoading ? 'Creating account...' : 'Create account'}
                </Button>
                <Typography variant="body2" align="center">
                  <MLink component={Link} to="/login">Already have an account? Sign in</MLink>
                </Typography>
              </Box>
            </form>
          </CardContent>
        </Card>
      </Box>
      <LoadingOverlay isVisible={isLoading} message="Creating account..." />
      <Toaster position="top-right" />
    </>
  );
};
