import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  StatusBar,
  Image,
} from 'react-native';
import Input from '../components/Input';
import { validateCPF, validatePassword } from '../utils/validation';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';

const LoginScreen: React.FC = () => {
  const { colors, isDark } = useTheme();
  const { login, loading } = useAuth();
  const appVersion = Constants.nativeBuildVersion
    ?? String(Constants.expoConfig?.android?.versionCode ?? Constants.expoConfig?.version ?? '—');
  const [cpf, setCpf] = useState('');
  const [password, setPassword] = useState('');
  const [cpfError, setCpfError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const fieldsEdited = useRef(false);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync('ecampo.last-login')
      .then(value => {
        if (!active || fieldsEdited.current || !value) return;
        const credentials = JSON.parse(value) as { cpf?: string; password?: string };
        if (credentials.cpf) setCpf(formatCPF(credentials.cpf));
        if (credentials.password) setPassword(credentials.password);
      })
      .catch(error => console.warn('Não foi possível recuperar o último login salvo:', error));
    return () => { active = false; };
  }, []);

  const formatCPF = (value: string) => {
    const cleaned = value.replace(/\D/g, '');
    let formatted = cleaned;
    
    if (cleaned.length > 3 && cleaned.length <= 6) {
      formatted = cleaned.replace(/(\d{3})(\d{0,3})/, '$1.$2');
    } else if (cleaned.length > 6 && cleaned.length <= 9) {
      formatted = cleaned.replace(/(\d{3})(\d{3})(\d{0,3})/, '$1.$2.$3');
    } else if (cleaned.length > 9) {
      formatted = cleaned.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, '$1.$2.$3-$4');
    }
    
    return formatted;
  };

  const handleCPFChange = (value: string) => {
    const formatted = formatCPF(value);
    setCpf(formatted);
  };

  const handleLogin = async () => {
    const cleanedCPF = cpf.replace(/\D/g, '');
    
    const cpfValidation = validateCPF(cleanedCPF);
    const passwordValidation = validatePassword(password);

    setCpfError(cpfValidation);
    setPasswordError(passwordValidation);

    if (cpfValidation || passwordValidation) {
      return;
    }

    try {
      await login(cleanedCPF, password);
    } catch (error: any) {
      const message = error.message || 'Ocorreu um erro ao fazer login. Tente novamente.';
      Alert.alert('Erro no login', message);
    }
  };
  const navigateToForgotPassword = () => {
    Alert.alert(
      'Esqueceu a senha?',
      'Entre em contato com o suporte Geotec para recuperar seu acesso.',
      [{ text: 'CONFIRMAR' }]
    );
  };

  return (
    <>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
        <KeyboardAvoidingView
          style={[styles.container, { backgroundColor: colors.background }]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
        <ScrollView contentContainerStyle={styles.scrollContainer}>
          <View style={styles.content}>
            <Image source={require('../../assets/logoEcampo.png')} style={styles.logo} resizeMode="contain" />
            <Text style={[styles.title, { color: colors.text }]}>Bem-vindo ao e-Campo</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Faça login com seu CPF e Senha</Text>

            <Input
              label="CPF"
              value={cpf}
              onChangeText={(value) => { fieldsEdited.current = true; handleCPFChange(value); }}
              placeholder="000.000.000-00"
              keyboardType="numeric"
              maxLength={14}
              autoCapitalize="none"
              autoComplete="username"
              error={cpfError}
            />

            <Input
              label="Senha"
              value={password}
              onChangeText={(value) => { fieldsEdited.current = true; setPassword(value); }}
              placeholder="Digite sua senha"
              secureTextEntry
              autoComplete="current-password"
              error={passwordError}
              maxLength={30}
              
            />

            <TouchableOpacity 
              style={styles.forgotPassword}
              onPress={navigateToForgotPassword}
            >
              <Text style={styles.forgotPasswordText}>Esqueceu a senha?</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.buttonText}>Entrar</Text>
              )}
            </TouchableOpacity>
            <Text style={[styles.footerText]}>
             © GEOTEC - 2026 Todos os direitos reservados.
            </Text>
            <Text style={[styles.versionText, { color: colors.textSecondary }]}>
              Versão {appVersion}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: 24,
    paddingVertical: 40,
  },
  logo: {
    width: 150,
    height: 150,
    alignSelf: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 30,
    fontWeight: 'bold',
    marginBottom: 10,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 16,
    marginBottom: 30,
    textAlign: 'center',
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginBottom: 24,
  },
  forgotPasswordText: {
    color: '#007AFF',
    fontSize: 14,
  },
  button: {
    backgroundColor: '#4CAF50',
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 16,
    borderRadius: 8,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
  footerText: {
    color: '#000000',
    textAlign: 'center',
  },
  versionText: {
    fontSize: 12,
    marginTop: 6,
    textAlign: 'center',
  }
 
});

export default LoginScreen;
