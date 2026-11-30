import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { API } from '../config/api.config';

export type Papel = 'ADMIN' | 'USUARIO';

export interface LoginResponse {
  token: string;
  nome: string;
  email: string;
  papel: Papel;
}

const URL_LOGIN = `${API.auth}/login`;
const URL_REGISTRO = `${API.auth}/register`;
const CHAVE_TOKEN = 'token';
const CHAVE_NOME = 'nome';

@Injectable({ providedIn: 'root' })
export class AuthService {

  private readonly http = inject(HttpClient);

  login(email: string, senha: string): Observable<LoginResponse> {
    return this.http
      .post<LoginResponse>(URL_LOGIN, { email, senha })
      .pipe(tap(resposta => this.guardarSessao(resposta)));
  }

  /**
   * Cadastro público. O back sempre cria o colaborador como USUARIO e já
   * devolve o token, então o usuário entra logado logo depois de se cadastrar.
   */
  registrar(nome: string, email: string, senha: string): Observable<LoginResponse> {
    return this.http
      .post<LoginResponse>(URL_REGISTRO, { nome, email, senha })
      .pipe(tap(resposta => this.guardarSessao(resposta)));
  }

  guardarSessao(resposta: LoginResponse): void {
    localStorage.setItem(CHAVE_TOKEN, resposta.token);
    localStorage.setItem(CHAVE_NOME, resposta.nome);
  }

  get token(): string | null {
    return localStorage.getItem(CHAVE_TOKEN);
  }

  get nome(): string | null {
    return localStorage.getItem(CHAVE_NOME);
  }

  get papel(): Papel | null {
    const valor = this.lerPayload()?.papel;
    return valor === 'ADMIN' || valor === 'USUARIO' ? valor : null;
  }

  get isAdmin(): boolean {
    return this.papel === 'ADMIN';
  }

  get estaLogado(): boolean {
    const exp = this.lerPayload()?.exp;
    return typeof exp === 'number' && exp * 1000 > Date.now();
  }

  sair(): void {
    localStorage.removeItem(CHAVE_TOKEN);
    localStorage.removeItem(CHAVE_NOME);
  }

  private lerPayload(): { exp?: number; papel?: string } | null {
    const token = this.token;
    if (!token) {
      return null;
    }
    try {
      const payload = token.split('.')[1];
      const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(json);
    } catch {
      return null;
    }
  }
}