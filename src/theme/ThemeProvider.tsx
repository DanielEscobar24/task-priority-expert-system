'use client';
import {ThemeProvider,createTheme,CssBaseline} from '@mui/material';
import {AppRouterCacheProvider} from '@mui/material-nextjs/v15-appRouter';
import {appPalette} from './palette';
const palette=appPalette.dark;
const theme=createTheme({palette:{mode:'dark',background:{default:palette.background,paper:palette.surface},text:{primary:palette.text,secondary:palette.muted},primary:{main:palette.primary,light:palette.primaryLight,dark:palette.primaryDark,contrastText:palette.onPrimary},divider:palette.border,action:{selected:palette.selected,hover:palette.hover},error:{main:palette.error}},typography:{fontFamily:'Arial, Helvetica, sans-serif'}});
export default function AppThemeProvider({children}:{children:React.ReactNode}){
 return <AppRouterCacheProvider><ThemeProvider theme={theme}><CssBaseline/>{children}</ThemeProvider></AppRouterCacheProvider>;
}
