import React, { useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAppSelector } from '../store/hooks';
import { selectUser } from '../store/authSlice';
import { selectViewport } from '../store/canvasSlice';
// import { selectOnlineUsersList, selectOnlineUsersCount, selectPresenceConnection } from '../store/presenceSlice';
import { Canvas, NotificationOverlay, useNotifications, ChatWindow, CommandQueue, PresenceList } from '../components';
import { usePresence, useCursorTracking } from '../hooks';
// import { getComplementaryColor } from '../utils/colorUtils';
import { CANVAS_CONFIG } from '../types/canvas';
import { startQueueProcessor } from '../ai/queueProcessor';
import { Box, AppBar, Toolbar, Typography, Avatar, Button, Paper, Stack, Divider, Tooltip } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import TextFieldsIcon from '@mui/icons-material/TextFields';
import CropSquareIcon from '@mui/icons-material/CropSquare';
import CircleIcon from '@mui/icons-material/Circle';
import SpaceBarIcon from '@mui/icons-material/SpaceBar';
import ViewWeekIcon from '@mui/icons-material/ViewWeek';
import GridViewIcon from '@mui/icons-material/GridView';
import AlignHorizontalCenterIcon from '@mui/icons-material/AlignHorizontalCenter';
import AlignVerticalCenterIcon from '@mui/icons-material/AlignVerticalCenter';
import { useEffect, useRef, useState } from 'react';

/**
 * Main canvas application page (protected route)
 * Features collaborative canvas with real-time sync
 */
export const CanvasPage: React.FC = () => {
  const params = useParams<{ canvasId?: string }>();
  const user = useAppSelector(selectUser);
  // const selectedObject = useAppSelector(selectSelectedObject);
  const viewport = useAppSelector(selectViewport);
  // const onlineUsers = useAppSelector(selectOnlineUsersList);
  // const onlineUsersCount = useAppSelector(selectOnlineUsersCount);
  // const isPresenceConnected = useAppSelector(selectPresenceConnection);
  const { notifications, addNotification, dismissNotification } = useNotifications();

  // Use display name if available, otherwise use email address
  const displayName = user?.displayName || user?.email || 'Unknown User';

  // Phase 5: Initialize presence and cursor tracking
  const { updateActivity } = usePresence({
    canvasId: params.canvasId || 'main', // Parameterized; fallback to 'main'
    user,
    enabled: !!user
  });

  const { handleMouseMove, handleMouseLeave } = useCursorTracking({
    canvasId: params.canvasId || 'main',
    user,
    viewport,
    canvasWidth: CANVAS_CONFIG.VIEWPORT_WIDTH,
    canvasHeight: CANVAS_CONFIG.VIEWPORT_HEIGHT,
    enabled: !!user
  });

  // Start a lightweight queue processor on mount (client lock via onSnapshot)
  React.useEffect(() => {
    (window as any).__ACTIVE_CANVAS_ID__ = params.canvasId || 'main';
    startQueueProcessor(params.canvasId || 'main');
    // Expose Redux store for aiGetViewportCenter to reference viewport safely
    try { (window as any).__REDUX_STORE__ = (window as any).__REDUX_STORE__ || require('../store').store; } catch {}
  }, []);


  // Handle add rectangle button
  const handleAddRectangle = useCallback(async () => {
    try {
      if ((window as any).canvasAddRectangle) {
        (window as any).canvasAddRectangle();
        // Update user activity on edit action
        await updateActivity();
      }
    } catch (error) {
      console.error('Error adding rectangle:', error);
    }
  }, [updateActivity]);

  const handleAddCircle = useCallback(async () => {
    try {
      if ((window as any).canvasAddCircle) {
        (window as any).canvasAddCircle();
        await updateActivity();
      }
    } catch (error) {
      console.error('Error adding circle:', error);
    }
  }, [updateActivity]);

  const handleAddText = useCallback(async () => {
    try {
      if ((window as any).canvasAddText) {
        (window as any).canvasAddText();
        await updateActivity();
      }
    } catch (error) {
      console.error('Error adding text:', error);
    }
  }, [updateActivity]);

  const handleDeleteSelected = useCallback(async () => {
    try {
      if ((window as any).canvasDeleteSelected) {
        (window as any).canvasDeleteSelected();
        await updateActivity();
      }
    } catch (error) {
      console.error('Error deleting object:', error);
    }
  }, [updateActivity]);

  // Arrangement handlers
  const callAndActivity = useCallback(async (fnName: string) => {
    try {
      const fn = (window as any)[fnName];
      if (typeof fn === 'function') {
        await fn();
        await updateActivity();
      }
    } catch (error) {
      console.error(`Error calling ${fnName}:`, error);
    }
  }, [updateActivity]);

  // Auto-resize canvas: observe the paper container size
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: CANVAS_CONFIG.VIEWPORT_WIDTH, height: CANVAS_CONFIG.VIEWPORT_HEIGHT });

  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const height = Math.max(200, Math.floor(rect.height));
      const width = Math.max(300, Math.floor(rect.width));
      setCanvasSize({ width, height });
    };
    update();
    const ro = new ResizeObserver(() => update());
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => { ro.disconnect(); window.removeEventListener('resize', update); };
  }, []);


  return (
    <Box display="flex" flexDirection="column" minHeight="100vh">
      <AppBar position="static" color="default" elevation={1}>
        <Toolbar sx={{ gap: 2 }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }} noWrap>
            Collab Canvas
          </Typography>
          <Typography variant="body2" sx={{ display: { xs: 'none', sm: 'block' } }} noWrap>
            Welcome, {displayName}
          </Typography>
          <Avatar sx={{ width: 32, height: 32, bgcolor: user?.color || '#6b7280' }} title={displayName}>
            {displayName.charAt(0).toUpperCase()}
          </Avatar>
          <Button component={Link} to="/logout" size="small">Sign out</Button>
        </Toolbar>
      </AppBar>

      <Box component="main" sx={{ p: 2, flex: 1, overflow: 'auto' }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 4fr) minmax(300px, 1.4fr)' }, gap: 2, alignItems: 'stretch' }}>
          {/* Left: Canvas and toolbars (approx 80%) */}
          <Box>
            <Paper variant="outlined" sx={{ position: 'relative', p: 2, height: { xs: 'auto', sm: 'calc(100vh - 120px)' }, minHeight: 360 }}>
              {/* Create/Delete toolbar at top-left of canvas card */}
              <Stack direction="row" spacing={1} sx={{ position: 'absolute', top: 8, left: 8, zIndex: 10, bgcolor: 'background.paper', p: 1, borderRadius: 1, boxShadow: 1, border: '1px solid', borderColor: 'divider' }}>
                <Tooltip title="Create Text"><Button size="small" variant="outlined" startIcon={<TextFieldsIcon />} onClick={handleAddText}>Text</Button></Tooltip>
                <Tooltip title="Create Rectangle"><Button size="small" variant="outlined" startIcon={<CropSquareIcon />} onClick={handleAddRectangle}>Rect</Button></Tooltip>
                <Tooltip title="Create Circle"><Button size="small" variant="outlined" startIcon={<CircleIcon />} onClick={handleAddCircle}>Circle</Button></Tooltip>
                <Divider flexItem orientation="vertical" />
                <Tooltip title="Delete Selected"><Button size="small" color="error" variant="outlined" startIcon={<DeleteIcon />} onClick={handleDeleteSelected}>Delete</Button></Tooltip>
              </Stack>

              {/* Vertical arrange toolbar at far left of canvas area */}
              <Stack spacing={1} sx={{ position: 'absolute', top: 64, left: 8, zIndex: 9, bgcolor: 'background.paper', p: 1, borderRadius: 1, boxShadow: 1, border: '1px solid', borderColor: 'divider' }}>
                <Tooltip title="Arrange Horizontal"><Button size="small" variant="outlined" startIcon={<SpaceBarIcon />} onClick={() => callAndActivity('canvasArrangeHorizontal')}>Horizontal</Button></Tooltip>
                <Tooltip title="Arrange Vertical"><Button size="small" variant="outlined" startIcon={<ViewWeekIcon />} onClick={() => callAndActivity('canvasArrangeVertical')}>Vertical</Button></Tooltip>
                <Tooltip title="Arrange Grid"><Button size="small" variant="outlined" startIcon={<GridViewIcon />} onClick={() => callAndActivity('canvasArrangeGrid')}>Grid</Button></Tooltip>
                <Tooltip title="Distribute Horizontally"><Button size="small" variant="outlined" startIcon={<AlignHorizontalCenterIcon />} onClick={() => callAndActivity('canvasDistributeHorizontal')}>Dist H</Button></Tooltip>
                <Tooltip title="Distribute Vertically"><Button size="small" variant="outlined" startIcon={<AlignVerticalCenterIcon />} onClick={() => callAndActivity('canvasDistributeVertical')}>Dist V</Button></Tooltip>
              </Stack>

              {/* Canvas fills the card */}
              <Box sx={{ height: { xs: 480, sm: '100%' } }} ref={canvasContainerRef}>
                <Canvas 
                  width={canvasSize.width}
                  height={canvasSize.height}
                  onNotification={addNotification}
                  onMouseMove={handleMouseMove}
                  onMouseLeave={handleMouseLeave}
                  onUserActivity={updateActivity}
                />
              </Box>
            </Paper>
          </Box>

          {/* Right column: Presence + Chat + Queue */}
          <Box>
            <Stack spacing={2} sx={{ height: { xs: 'auto', sm: 'calc(100vh - 120px)' } }}>
              <Box sx={{ minHeight: { md: '12%' } }}>
                <PresenceList title="Presence" />
              </Box>
              <Box sx={{ flex: 1, minHeight: 0 }}>
                <ChatWindow
                  canvasId={params.canvasId || 'main'}
                  userId={user?.uid || 'anonymous'}
                  displayName={displayName}
                  height="100%"
                />
              </Box>
              <Box sx={{ minHeight: { md: '12%' } }}>
                <CommandQueue canvasId={params.canvasId || 'main'} />
              </Box>
            </Stack>
          </Box>
        </Box>
      </Box>

      <NotificationOverlay
        notifications={notifications}
        onDismiss={dismissNotification}
      />
    </Box>
  );
};

