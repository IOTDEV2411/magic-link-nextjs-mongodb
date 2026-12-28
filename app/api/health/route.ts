import { NextRequest, NextResponse } from 'next/server';
import { pingDatabase } from '@/lib/db';

export async function GET(request: NextRequest) {
  // Acceder a cabeceras fuerza ejecución dinámica en Next.js 16 con cacheComponents
  // sin requerir `export const dynamic` (no soportado con cacheComponents: true).
  void request.headers.get('accept');

  const timestamp = new Date().toISOString();

  try {
    const connected = await pingDatabase();
    if (!connected) {
      return NextResponse.json(
        {
          status: 'error',
          database: 'disconnected',
          code: 'DATABASE_UNAVAILABLE',
          error: 'La base de datos no respondió al ping.',
          timestamp,
        },
        {
          status: 503,
          headers: {
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    return NextResponse.json(
      {
        status: 'ok',
        database: 'connected',
        timestamp,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch {
    return NextResponse.json(
      {
        status: 'error',
        database: 'disconnected',
        code: 'DATABASE_UNAVAILABLE',
        error: 'Base de datos no disponible.',
        timestamp,
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
