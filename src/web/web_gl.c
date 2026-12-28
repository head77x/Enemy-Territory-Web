/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */

/*

/*
 * web_gl.c
 *
 * The OpenGL 1.x subset that the renderer uses, on top of WebGL (through Emscripten's GLES2 API).
 *
 * How it works: calls do not go to WebGL one by one. State changes and draws are written to a command
 * list, and the vertices and indices of every draw are copied into two staging buffers. Flush uploads
 * the staging buffers once and replays the list. That keeps the number of buffer uploads per frame small
 * (one or two instead of several per draw), which is what costs time in a browser. State that does not
 * change is dropped while recording.
 *
 * Anything that needs the real GL state at once (texture uploads, reading pixels) flushes first; after a
 * flush the real state equals the recorded state.
 */

#include <GLES2/gl2.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "web_gl.h"

/* OpenGL 1.x names that GLES2 does not have. */
#define OLD_LINE                0x1B01
#define OLD_QUADS               0x0007
#define OLD_QUAD_STRIP          0x0008
#define OLD_POLYGON             0x0009
#define OLD_PROJECTION          0x1701
#define OLD_VERTEX_ARRAY        0x8074
#define OLD_COLOR_ARRAY         0x8076
#define OLD_TEXTURE_COORD_ARRAY 0x8078
#define OLD_ALPHA_TEST          0x0BC0
#define OLD_FOG                 0x0B60
#define OLD_FOG_DENSITY         0x0B62
#define OLD_FOG_START           0x0B63
#define OLD_FOG_END             0x0B64
#define OLD_FOG_MODE            0x0B65
#define OLD_FOG_COLOR           0x0B66
#define OLD_EXP                 0x0800
#define OLD_EXP2                0x0801
#define OLD_CLIP_PLANE0         0x3000
#define OLD_POLYGON_OFFSET_LINE 0x2A02
#define OLD_TEXTURE_ENV_MODE    0x2200
#define OLD_DECAL               0x2101
#define OLD_ADD                 0x0104
#define OLD_CLAMP               0x2900
#define OLD_CLAMP_TO_BORDER     0x812D
#define OLD_MAX_TEXTURE_UNITS   0x84E2
#define OLD_GENERATE_MIPMAP     0x8191
#define TEXTURE_MAX_ANISOTROPY  0x84FE

#define NUM_UNITS               2
#define MATRIX_STACK            16
#define MAX_PROGRAMS            256
#define MAX_INDEXED_VERTICES    65536       /* indices are 16 bit */

/* ================================================================== growing buffers */

typedef struct {
	unsigned char *data;
	int size, capacity;
} growBuffer_t;

/* Reserve bytes at the end of a buffer (kept 4-byte aligned) and answer where they are. */
static void *Grow( growBuffer_t *b, int bytes ) {
	void *at;

	bytes = ( bytes + 3 ) & ~3;
	if ( b->size + bytes > b->capacity ) {
		int capacity = b->capacity ? b->capacity : 1 << 16;

		while ( capacity < b->size + bytes ) {
			capacity *= 2;
		}
		b->data = realloc( b->data, capacity );
		if ( !b->data ) {
			abort();
		}
		b->capacity = capacity;
	}
	at = b->data + b->size;
	b->size += bytes;
	return at;
}

/* ================================================================== types and state */

typedef enum {
	OP_CAPABILITY,      /* capability, on */
	OP_TEXTURE,         /* unit, texture */
	OP_BLEND,           /* source, destination */
	OP_DEPTH_MASK,
	OP_DEPTH_FUNC,
	OP_DEPTH_RANGE,     /* near, far as float bits */
	OP_CULL_FACE,
	OP_COLOR_MASK,      /* r, g, b, a */
	OP_VIEWPORT,
	OP_SCISSOR,
	OP_POLYGON_OFFSET,  /* factor, units as float bits */
	OP_STENCIL_FUNC,
	OP_STENCIL_OP,
	OP_STENCIL_MASK,
	OP_CLEAR_COLOR,     /* four float bits */
	OP_CLEAR_DEPTH,
	OP_CLEAR_STENCIL,
	OP_LINE_WIDTH,
	OP_CLEAR,
	OP_DRAW,            /* index of the draw */
	NUM_OPS
} op_t;

#define OP_ARGS     4

typedef struct {
	int op;
	int arg[OP_ARGS];
} command_t;

enum { ATTR_POSITION, ATTR_COLOR, ATTR_TEXCOORD0, ATTR_TEXCOORD1, NUM_ATTRIBUTES };

/* One vertex attribute of a draw: its data in the vertex staging buffer, or a constant when offset is -1. */
typedef struct {
	int offset;
	int size;
	GLenum type;
	int stride;
	float constant[4];
} attribute_t;

/* What the shaders need. Consecutive draws with equal values share one block. */
typedef struct {
	float mvp[16];
	float eyeZ[4];      /* third row of the modelview matrix; the fog distance is -dot( eyeZ, position ) */
	float clip[4];      /* the clip plane in object space */
	float fogColor[4];
	float fog[4];       /* start, end, density */
	float alphaRef;
} uniforms_t;

typedef struct {
	int program;
	int uniforms;
	GLenum mode;
	int indexOffset, indexCount;
	attribute_t attribute[NUM_ATTRIBUTES];
} draw_t;

typedef struct {
	int key;
	GLuint name;
	GLint mvp, eyeZ, clip, fogColor, fog, alphaRef;
	int applied;        /* the uniform block it holds, -1 for none */
} program_t;

/* A client side array, as set by gl*Pointer. */
typedef struct {
	int enabled, size, stride;
	GLenum type;
	const unsigned char *pointer;
} clientArray_t;

/* Everything the layer knows. One WebGL context means one of these. */
static struct {
	/* recorded this flush */
	growBuffer_t commands, draws, uniforms, vertices, indices;

	/* last recorded value of each kind of state, to drop repeats */
	int lastArg[NUM_OPS][OP_ARGS];
	int lastValid[NUM_OPS];
	int capability[8];                  /* -1 unknown, 0 off, 1 on */
	int boundTexture[NUM_UNITS];

	/* fixed function state */
	int matrixMode;                     /* 0 modelview, 1 projection */
	float matrix[2][16];
	float stack[2][MATRIX_STACK][16];
	int depth[2];
	int unit, clientUnit;
	int textureOn[NUM_UNITS], textureEnv[NUM_UNITS];
	int alphaOn, fogOn, clipOn, polygonLines, generateMipmap;
	GLenum alphaFunc, fogMode;
	float alphaRef, fogColor[4], fog[4], clipEye[4];
	int uniformsDirty;
	clientArray_t position, color, texCoord[NUM_UNITS];
	float currentColor[4], currentTexCoord[NUM_UNITS][2];

	/* compiled vertex arrays: the positions stay valid until unlock, so later passes reuse them */
	int lockCount, lockedOffset;
	const unsigned char *lockedPointer;
	const void *lockedIndices;
	int lockedIndexCount, lockedIndexOffset;

	/* glBegin .. glEnd */
	GLenum immediateMode;
	int immediateStart, immediateCount;

	/* real GL objects and what is applied to them */
	program_t program[MAX_PROGRAMS];
	int numPrograms;
	GLuint vertexBuffer, indexBuffer;
	int realUnit, realProgram;
	attribute_t realAttribute[NUM_ATTRIBUTES];

	webGLStats_t counting, finished;
} gl;

static const GLenum realCapability[8] = {
	GL_BLEND, GL_DEPTH_TEST, GL_CULL_FACE, GL_SCISSOR_TEST, GL_STENCIL_TEST, GL_POLYGON_OFFSET_FILL, GL_DITHER, 0
};

typedef union { float f; int i; } bits_t;
static int FloatBits( float f ) { bits_t b; b.f = f; return b.i; }
static float BitsFloat( int i ) { bits_t b; b.i = i; return b.f; }

/* ================================================================== recording */

static void RecordCommand( int op, int a, int b, int c, int d ) {
	command_t *cmd = Grow( &gl.commands, sizeof( command_t ) );

	cmd->op = op;
	cmd->arg[0] = a;
	cmd->arg[1] = b;
	cmd->arg[2] = c;
	cmd->arg[3] = d;
}

/* Record a state change, unless it is what was recorded last. */
static void RecordState( int op, int a, int b, int c, int d ) {
	int *last = gl.lastArg[op];

	if ( gl.lastValid[op] && last[0] == a && last[1] == b && last[2] == c && last[3] == d ) {
		return;
	}
	gl.lastValid[op] = 1;
	last[0] = a;
	last[1] = b;
	last[2] = c;
	last[3] = d;
	gl.counting.stateChanges++;
	RecordCommand( op, a, b, c, d );
}

/* ================================================================== shaders */

/* The parts of a program key. */
#define KEY_TEXTURE( unit )     ( 1 << ( unit ) )
#define KEY_ENV( unit, mode )   ( ( mode ) << ( 2 + 2 * ( unit ) ) )
#define KEY_ALPHA( mode )       ( ( mode ) << 6 )
#define KEY_FOG( mode )         ( ( mode ) << 8 )
#define KEY_CLIP                ( 1 << 10 )

enum { ENV_MODULATE, ENV_REPLACE, ENV_DECAL, ENV_ADD };
enum { ALPHA_ANY, ALPHA_GREATER, ALPHA_LESS, ALPHA_GEQUAL };
enum { FOG_OFF, FOG_IS_LINEAR, FOG_IS_EXP, FOG_IS_EXP2 };

static int EnvKey( int env ) {
	switch ( env ) {
	case GL_REPLACE: return ENV_REPLACE;
	case OLD_DECAL: return ENV_DECAL;
	case OLD_ADD: return ENV_ADD;
	default: return ENV_MODULATE;
	}
}

static int ProgramKey( void ) {
	int key = 0, i;

	for ( i = 0; i < NUM_UNITS; i++ ) {
		if ( gl.textureOn[i] ) {
			key |= KEY_TEXTURE( i ) | KEY_ENV( i, EnvKey( gl.textureEnv[i] ) );
		}
	}
	if ( gl.alphaOn ) {
		key |= KEY_ALPHA( gl.alphaFunc == GL_GREATER ? ALPHA_GREATER : gl.alphaFunc == GL_LESS ? ALPHA_LESS : gl.alphaFunc == GL_GEQUAL ? ALPHA_GEQUAL : ALPHA_ANY );
	}
	if ( gl.fogOn ) {
		key |= KEY_FOG( gl.fogMode == OLD_EXP ? FOG_IS_EXP : gl.fogMode == OLD_EXP2 ? FOG_IS_EXP2 : FOG_IS_LINEAR );
	}
	if ( gl.clipOn ) {
		key |= KEY_CLIP;
	}
	return key;
}

static GLuint CompileShader( GLenum type, const char *source ) {
	GLuint shader = glCreateShader( type );
	GLint ok = 0;

	glShaderSource( shader, 1, &source, NULL );
	glCompileShader( shader );
	glGetShaderiv( shader, GL_COMPILE_STATUS, &ok );
	if ( !ok ) {
		char log[1024];

		glGetShaderInfoLog( shader, sizeof( log ), NULL, log );
		fprintf( stderr, "WebGL shader did not compile: %s\n%s\n", log, source );
	}
	return shader;
}

static int FindProgram( int key ) {
	static const char *vertexSource =
		"attribute vec4 aPosition;attribute vec4 aColor;attribute vec2 aTex0;attribute vec2 aTex1;"
		"uniform mat4 uMvp;uniform vec4 uEyeZ;uniform vec4 uClip;"
		"varying vec4 vColor;varying highp vec2 vTex0;varying highp vec2 vTex1;varying highp vec2 vFogClip;"
		"void main(){gl_Position=uMvp*aPosition;vColor=aColor;vTex0=aTex0;vTex1=aTex1;"
		"vFogClip=vec2(-dot(uEyeZ,aPosition),dot(uClip,aPosition));}";
	static const char *envSource[4] = {
		"c*=t;", "c=t;", "c.rgb=mix(c.rgb,t.rgb,t.a);", "c.rgb=min(c.rgb+t.rgb,vec3(1.0));c.a*=t.a;"
	};
	static const char *alphaSource[4] = {
		"", "if(c.a<=uAlphaRef)discard;", "if(c.a>=uAlphaRef)discard;", "if(c.a<uAlphaRef)discard;"
	};
	static const char *fogSource[4] = {
		"",
		"highp float f=(uFog.y-abs(vFogClip.x))/(uFog.y-uFog.x);",
		"highp float f=exp(-uFog.z*abs(vFogClip.x));",
		"highp float f=uFog.z*vFogClip.x;f=exp(-f*f);"
	};
	char source[2048];
	program_t *p;
	int i;

	for ( i = 0; i < gl.numPrograms; i++ ) {
		if ( gl.program[i].key == key ) {
			return i;
		}
	}
	if ( gl.numPrograms == MAX_PROGRAMS ) {
		fprintf( stderr, "WebGL: too many shader programs\n" );
		abort();
	}

	snprintf( source, sizeof( source ),
			  "precision mediump float;uniform sampler2D uTex0;uniform sampler2D uTex1;uniform float uAlphaRef;"
			  "uniform vec4 uFogColor;uniform highp vec4 uFog;"
			  "varying vec4 vColor;varying highp vec2 vTex0;varying highp vec2 vTex1;varying highp vec2 vFogClip;"
			  "void main(){%svec4 c=vColor;vec4 t;%s%s%s%s%s%s%sgl_FragColor=c;}",
			  key & KEY_CLIP ? "if(vFogClip.y<0.0)discard;" : "",
			  key & KEY_TEXTURE( 0 ) ? "t=texture2D(uTex0,vTex0);" : "",
			  key & KEY_TEXTURE( 0 ) ? envSource[( key >> 2 ) & 3] : "",
			  key & KEY_TEXTURE( 1 ) ? "t=texture2D(uTex1,vTex1);" : "",
			  key & KEY_TEXTURE( 1 ) ? envSource[( key >> 4 ) & 3] : "",
			  alphaSource[( key >> 6 ) & 3],
			  fogSource[( key >> 8 ) & 3],
			  ( key >> 8 ) & 3 ? "c.rgb=mix(uFogColor.rgb,c.rgb,clamp(f,0.0,1.0));" : "" );

	p = &gl.program[gl.numPrograms];
	p->key = key;
	p->applied = -1;
	p->name = glCreateProgram();
	glAttachShader( p->name, CompileShader( GL_VERTEX_SHADER, vertexSource ) );
	glAttachShader( p->name, CompileShader( GL_FRAGMENT_SHADER, source ) );
	glBindAttribLocation( p->name, ATTR_POSITION, "aPosition" );
	glBindAttribLocation( p->name, ATTR_COLOR, "aColor" );
	glBindAttribLocation( p->name, ATTR_TEXCOORD0, "aTex0" );
	glBindAttribLocation( p->name, ATTR_TEXCOORD1, "aTex1" );
	glLinkProgram( p->name );
	glUseProgram( p->name );
	gl.realProgram = gl.numPrograms;
	glUniform1i( glGetUniformLocation( p->name, "uTex0" ), 0 );
	glUniform1i( glGetUniformLocation( p->name, "uTex1" ), 1 );
	p->mvp = glGetUniformLocation( p->name, "uMvp" );
	p->eyeZ = glGetUniformLocation( p->name, "uEyeZ" );
	p->clip = glGetUniformLocation( p->name, "uClip" );
	p->fogColor = glGetUniformLocation( p->name, "uFogColor" );
	p->fog = glGetUniformLocation( p->name, "uFog" );
	p->alphaRef = glGetUniformLocation( p->name, "uAlphaRef" );
	return gl.numPrograms++;
}

/* ================================================================== replay */

static void ApplyAttribute( int index, const attribute_t *a ) {
	attribute_t *real = &gl.realAttribute[index];

	if ( !memcmp( real, a, sizeof( *a ) ) ) {
		return;
	}
	if ( a->offset < 0 ) {
		if ( real->offset != -1 ) {
			glDisableVertexAttribArray( index );
		}
		glVertexAttrib4fv( index, a->constant );
	} else {
		if ( real->offset < 0 ) {
			glEnableVertexAttribArray( index );
		}
		glVertexAttribPointer( index, a->size, a->type, a->type == GL_UNSIGNED_BYTE, a->stride, (const void *)(intptr_t)a->offset );
	}
	*real = *a;
}

static void ApplyUniforms( program_t *p, int block ) {
	const uniforms_t *u = (const uniforms_t *)gl.uniforms.data + block;

	if ( p->applied == block ) {
		return;
	}
	p->applied = block;
	glUniformMatrix4fv( p->mvp, 1, GL_FALSE, u->mvp );
	if ( p->key & KEY_ALPHA( 3 ) ) {
		glUniform1f( p->alphaRef, u->alphaRef );
	}
	if ( p->key & KEY_FOG( 3 ) ) {
		glUniform4fv( p->eyeZ, 1, u->eyeZ );
		glUniform4fv( p->fogColor, 1, u->fogColor );
		glUniform4fv( p->fog, 1, u->fog );
	}
	if ( p->key & KEY_CLIP ) {
		glUniform4fv( p->clip, 1, u->clip );
	}
}

static void ReplayDraw( const draw_t *d ) {
	int i;

	if ( gl.realProgram != d->program ) {
		glUseProgram( gl.program[d->program].name );
		gl.realProgram = d->program;
	}
	ApplyUniforms( &gl.program[d->program], d->uniforms );
	for ( i = 0; i < NUM_ATTRIBUTES; i++ ) {
		ApplyAttribute( i, &d->attribute[i] );
	}
	glDrawElements( d->mode, d->indexCount, GL_UNSIGNED_SHORT, (const void *)(intptr_t)d->indexOffset );
}

static void Replay( const command_t *c ) {
	const int *a = c->arg;

	switch ( c->op ) {
	case OP_CAPABILITY:
		if ( a[1] ) {
			glEnable( a[0] );
		} else {
			glDisable( a[0] );
		}
		break;
	case OP_TEXTURE:
		if ( gl.realUnit != a[0] ) {
			glActiveTexture( GL_TEXTURE0 + a[0] );
			gl.realUnit = a[0];
		}
		glBindTexture( GL_TEXTURE_2D, a[1] );
		break;
	case OP_BLEND: glBlendFunc( a[0], a[1] ); break;
	case OP_DEPTH_MASK: glDepthMask( a[0] ); break;
	case OP_DEPTH_FUNC: glDepthFunc( a[0] ); break;
	case OP_DEPTH_RANGE: glDepthRangef( BitsFloat( a[0] ), BitsFloat( a[1] ) ); break;
	case OP_CULL_FACE: glCullFace( a[0] ); break;
	case OP_COLOR_MASK: glColorMask( a[0], a[1], a[2], a[3] ); break;
	case OP_VIEWPORT: glViewport( a[0], a[1], a[2], a[3] ); break;
	case OP_SCISSOR: glScissor( a[0], a[1], a[2], a[3] ); break;
	case OP_POLYGON_OFFSET: glPolygonOffset( BitsFloat( a[0] ), BitsFloat( a[1] ) ); break;
	case OP_STENCIL_FUNC: glStencilFunc( a[0], a[1], a[2] ); break;
	case OP_STENCIL_OP: glStencilOp( a[0], a[1], a[2] ); break;
	case OP_STENCIL_MASK: glStencilMask( a[0] ); break;
	case OP_CLEAR_COLOR: glClearColor( BitsFloat( a[0] ), BitsFloat( a[1] ), BitsFloat( a[2] ), BitsFloat( a[3] ) ); break;
	case OP_CLEAR_DEPTH: glClearDepthf( BitsFloat( a[0] ) ); break;
	case OP_CLEAR_STENCIL: glClearStencil( a[0] ); break;
	case OP_LINE_WIDTH: glLineWidth( BitsFloat( a[0] ) ); break;
	case OP_CLEAR: glClear( a[0] ); break;
	case OP_DRAW: ReplayDraw( (const draw_t *)gl.draws.data + a[0] ); break;
	}
}

/* Send everything recorded to WebGL. */
static void Flush( void ) {
	const command_t *c = (const command_t *)gl.commands.data;
	int n = gl.commands.size / sizeof( command_t ), i;

	if ( !n ) {
		return;
	}
	if ( gl.draws.size ) {
		glBufferData( GL_ARRAY_BUFFER, gl.vertices.size, gl.vertices.data, GL_STREAM_DRAW );
		glBufferData( GL_ELEMENT_ARRAY_BUFFER, gl.indices.size, gl.indices.data, GL_STREAM_DRAW );
		gl.counting.vertexBytes += gl.vertices.size;
	}
	for ( i = 0; i < n; i++ ) {
		Replay( &c[i] );
	}
	for ( i = 0; i < gl.numPrograms; i++ ) {
		gl.program[i].applied = -1;
	}
	/* Offsets start again at 0 with new data in the buffer; the pointers themselves stay valid. */
	gl.commands.size = gl.draws.size = gl.uniforms.size = gl.vertices.size = gl.indices.size = 0;
	gl.uniformsDirty = 1;
	gl.lockedOffset = -1;
	gl.lockedIndices = NULL;
	gl.counting.flushes++;
}

/* Flush, and make the current unit's texture the one that direct texture calls work on. */
static void FlushForTexture( void ) {
	Flush();
	if ( gl.realUnit != gl.unit ) {
		glActiveTexture( GL_TEXTURE0 + gl.unit );
		gl.realUnit = gl.unit;
	}
}

/* ================================================================== matrices */

static void Identity( float *m ) {
	memset( m, 0, 16 * sizeof( float ) );
	m[0] = m[5] = m[10] = m[15] = 1;
}

/* out = a * b, column major; out may be a or b */
static void Multiply( float *out, const float *a, const float *b ) {
	float r[16];
	int i, j;

	for ( i = 0; i < 4; i++ ) {
		for ( j = 0; j < 4; j++ ) {
			r[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3];
		}
	}
	memcpy( out, r, sizeof( r ) );
}

static float *Matrix( void ) {
	gl.uniformsDirty = 1;
	return gl.matrix[gl.matrixMode];
}

void WGL_MatrixMode( GLenum mode ) { gl.matrixMode = mode == OLD_PROJECTION; }
void WGL_LoadIdentity( void ) { Identity( Matrix() ); }
void WGL_LoadMatrixf( const float *m ) { memcpy( Matrix(), m, 16 * sizeof( float ) ); }

void WGL_PushMatrix( void ) {
	int *depth = &gl.depth[gl.matrixMode];

	if ( *depth < MATRIX_STACK ) {
		memcpy( gl.stack[gl.matrixMode][( *depth )++], gl.matrix[gl.matrixMode], 16 * sizeof( float ) );
	}
}

void WGL_PopMatrix( void ) {
	int *depth = &gl.depth[gl.matrixMode];

	if ( *depth > 0 ) {
		memcpy( Matrix(), gl.stack[gl.matrixMode][--( *depth )], 16 * sizeof( float ) );
	}
}

void WGL_Translatef( float x, float y, float z ) {
	float t[16];

	Identity( t );
	t[12] = x;
	t[13] = y;
	t[14] = z;
	Multiply( Matrix(), Matrix(), t );
}

void WGL_Ortho( double l, double r, double b, double t, double n, double f ) {
	float o[16];

	Identity( o );
	o[0] = 2 / ( r - l );
	o[5] = 2 / ( t - b );
	o[10] = -2 / ( f - n );
	o[12] = -( r + l ) / ( r - l );
	o[13] = -( t + b ) / ( t - b );
	o[14] = -( f + n ) / ( f - n );
	Multiply( Matrix(), Matrix(), o );
}

/* The index of a uniform block with the current values. */
static int CurrentUniforms( void ) {
	int count = gl.uniforms.size / sizeof( uniforms_t ), i;
	const float *mv = gl.matrix[0];
	uniforms_t *u;

	if ( !gl.uniformsDirty && count ) {
		return count - 1;
	}
	gl.uniformsDirty = 0;
	u = Grow( &gl.uniforms, sizeof( uniforms_t ) );
	Multiply( u->mvp, gl.matrix[1], mv );
	for ( i = 0; i < 4; i++ ) {
		const float *column = mv + i * 4;

		u->eyeZ[i] = column[2];
		u->clip[i] = gl.clipEye[0] * column[0] + gl.clipEye[1] * column[1] + gl.clipEye[2] * column[2] + gl.clipEye[3] * column[3];
	}
	memcpy( u->fogColor, gl.fogColor, sizeof( u->fogColor ) );
	memcpy( u->fog, gl.fog, sizeof( u->fog ) );
	u->alphaRef = gl.alphaRef;
	return count;
}

/* ================================================================== plain state */

void WGL_BlendFunc( GLenum s, GLenum d ) { RecordState( OP_BLEND, s, d, 0, 0 ); }
void WGL_DepthMask( GLboolean flag ) { RecordState( OP_DEPTH_MASK, flag != 0, 0, 0, 0 ); }
void WGL_DepthFunc( GLenum func ) { RecordState( OP_DEPTH_FUNC, func, 0, 0, 0 ); }
void WGL_DepthRange( double n, double f ) { RecordState( OP_DEPTH_RANGE, FloatBits( n ), FloatBits( f ), 0, 0 ); }
void WGL_CullFace( GLenum mode ) { RecordState( OP_CULL_FACE, mode, 0, 0, 0 ); }
void WGL_ColorMask( GLboolean r, GLboolean g, GLboolean b, GLboolean a ) { RecordState( OP_COLOR_MASK, r != 0, g != 0, b != 0, a != 0 ); }
void WGL_Viewport( GLint x, GLint y, GLsizei w, GLsizei h ) { RecordState( OP_VIEWPORT, x, y, w, h ); }
void WGL_Scissor( GLint x, GLint y, GLsizei w, GLsizei h ) { RecordState( OP_SCISSOR, x, y, w, h ); }
void WGL_PolygonOffset( float factor, float units ) { RecordState( OP_POLYGON_OFFSET, FloatBits( factor ), FloatBits( units ), 0, 0 ); }
void WGL_StencilFunc( GLenum func, GLint ref, GLuint mask ) { RecordState( OP_STENCIL_FUNC, func, ref, mask, 0 ); }
void WGL_StencilOp( GLenum fail, GLenum zfail, GLenum zpass ) { RecordState( OP_STENCIL_OP, fail, zfail, zpass, 0 ); }
void WGL_StencilMask( GLuint mask ) { RecordState( OP_STENCIL_MASK, mask, 0, 0, 0 ); }
void WGL_ClearColor( GLclampf r, GLclampf g, GLclampf b, GLclampf a ) { RecordState( OP_CLEAR_COLOR, FloatBits( r ), FloatBits( g ), FloatBits( b ), FloatBits( a ) ); }
void WGL_ClearDepth( double depth ) { RecordState( OP_CLEAR_DEPTH, FloatBits( depth ), 0, 0, 0 ); }
void WGL_ClearStencil( GLint s ) { RecordState( OP_CLEAR_STENCIL, s, 0, 0, 0 ); }
void WGL_LineWidth( float w ) { RecordState( OP_LINE_WIDTH, FloatBits( w ), 0, 0, 0 ); }
void WGL_Clear( GLbitfield mask ) { RecordCommand( OP_CLEAR, mask, 0, 0, 0 ); }

static void SetCapability( GLenum cap, int on ) {
	int i;

	switch ( cap ) {
	case GL_TEXTURE_2D: gl.textureOn[gl.unit] = on; return;
	case OLD_ALPHA_TEST: gl.alphaOn = on; return;
	case OLD_FOG: gl.fogOn = on; return;
	case OLD_CLIP_PLANE0: gl.clipOn = on; return;
	case OLD_POLYGON_OFFSET_LINE: return;       /* WebGL offsets filled polygons only */
	}
	for ( i = 0; realCapability[i]; i++ ) {
		if ( realCapability[i] == cap ) {
			if ( gl.capability[i] != on ) {
				gl.capability[i] = on;
				gl.counting.stateChanges++;
				RecordCommand( OP_CAPABILITY, cap, on, 0, 0 );
			}
			return;
		}
	}
	fprintf( stderr, "WebGL: capability 0x%x is not supported\n", cap );
}

void WGL_Enable( GLenum cap ) { SetCapability( cap, 1 ); }
void WGL_Disable( GLenum cap ) { SetCapability( cap, 0 ); }

void WGL_AlphaFunc( GLenum func, GLclampf ref ) {
	gl.alphaFunc = func;
	if ( gl.alphaRef != ref ) {
		gl.alphaRef = ref;
		gl.uniformsDirty = 1;
	}
}

void WGL_Fogfv( GLenum pname, const float *v ) {
	switch ( pname ) {
	case OLD_FOG_COLOR: memcpy( gl.fogColor, v, sizeof( gl.fogColor ) ); break;
	case OLD_FOG_START: gl.fog[0] = v[0]; break;
	case OLD_FOG_END: gl.fog[1] = v[0]; break;
	case OLD_FOG_DENSITY: gl.fog[2] = v[0]; break;
	case OLD_FOG_MODE: gl.fogMode = (GLenum)v[0]; break;
	default: return;                            /* the NVIDIA distance mode: always per pixel here */
	}
	gl.uniformsDirty = 1;
}

void WGL_Fogf( GLenum pname, float v ) { WGL_Fogfv( pname, &v ); }
void WGL_Fogi( GLenum pname, GLint v ) { WGL_Fogf( pname, (float)v ); }

/* The plane is given in the space of the current modelview matrix and kept in eye space, like OpenGL does. */
void WGL_ClipPlane( GLenum plane, const double *p ) {
	const float *m = gl.matrix[0];
	int i;

	(void)plane;
	/* The renderer only sets it under a rotation, whose inverse is its transpose. */
	for ( i = 0; i < 3; i++ ) {
		gl.clipEye[i] = m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2];
	}
	gl.clipEye[3] = p[3] - ( gl.clipEye[0] * m[12] + gl.clipEye[1] * m[13] + gl.clipEye[2] * m[14] );
	gl.uniformsDirty = 1;
}

void WGL_PolygonMode( GLenum face, GLenum mode ) { (void)face; gl.polygonLines = mode == OLD_LINE; }
void WGL_ShadeModel( GLenum mode ) { (void)mode; }      /* always smooth */
void WGL_PointSize( float s ) { (void)s; }              /* debug points stay one pixel */
void WGL_Hint( GLenum target, GLenum mode ) { (void)target; (void)mode; }
void WGL_DrawBuffer( GLenum buffer ) { (void)buffer; }  /* a canvas has one buffer to draw to */
void WGL_Finish( void ) { Flush(); }

/* Asking WebGL for errors stalls the browser until the graphics process answers, so only debug builds do. */
GLenum WGL_GetError( void ) {
#ifdef NDEBUG
	return GL_NO_ERROR;
#else
	Flush();
	return glGetError();
#endif
}

void WGL_GetIntegerv( GLenum pname, GLint *v ) {
	if ( pname == OLD_MAX_TEXTURE_UNITS ) {
		*v = NUM_UNITS;
		return;
	}
	glGetIntegerv( pname, v );
}

void WGL_GetFloatv( GLenum pname, GLfloat *v ) { glGetFloatv( pname, v ); }
const GLubyte *WGL_GetString( GLenum name ) { return glGetString( name ); }

/* ================================================================== textures */

void WGL_ActiveTexture( GLenum texture ) { gl.unit = ( texture - GL_TEXTURE0 ) % NUM_UNITS; }
void WGL_ClientActiveTexture( GLenum texture ) { gl.clientUnit = ( texture - GL_TEXTURE0 ) % NUM_UNITS; }

void WGL_BindTexture( GLenum target, GLuint texture ) {
	(void)target;
	if ( gl.boundTexture[gl.unit] != (int)texture ) {
		gl.boundTexture[gl.unit] = texture;
		gl.counting.stateChanges++;
		RecordCommand( OP_TEXTURE, gl.unit, texture, 0, 0 );
	}
}

void WGL_GenTextures( GLsizei n, GLuint *textures ) { glGenTextures( n, textures ); }

void WGL_DeleteTextures( GLsizei n, const GLuint *textures ) {
	int i, unit;

	Flush();
	for ( i = 0; i < n; i++ ) {
		for ( unit = 0; unit < NUM_UNITS; unit++ ) {
			if ( gl.boundTexture[unit] == (int)textures[i] ) {
				gl.boundTexture[unit] = 0;
			}
		}
	}
	glDeleteTextures( n, textures );
}

void WGL_TexEnvf( GLenum target, GLenum pname, float v ) {
	(void)target;
	if ( pname == OLD_TEXTURE_ENV_MODE ) {
		gl.textureEnv[gl.unit] = (int)v;
	}
}

/* Pixels always arrive as RGBA; WebGL wants the internal format to match them. */
void WGL_TexImage2D( GLenum target, GLint level, GLint internalFormat, GLsizei w, GLsizei h, GLint border, GLenum format, GLenum type, const void *pixels ) {
	(void)internalFormat;
	(void)border;
	FlushForTexture();
	glTexImage2D( target, level, format, w, h, 0, format, type, pixels );
}

void WGL_TexSubImage2D( GLenum target, GLint level, GLint x, GLint y, GLsizei w, GLsizei h, GLenum format, GLenum type, const void *pixels ) {
	FlushForTexture();
	glTexSubImage2D( target, level, x, y, w, h, format, type, pixels );
}

void WGL_CopyTexImage2D( GLenum target, GLint level, GLenum format, GLint x, GLint y, GLsizei w, GLsizei h, GLint border ) {
	(void)border;
	FlushForTexture();
	glCopyTexImage2D( target, level, format, x, y, w, h, 0 );
	if ( gl.generateMipmap ) {
		glGenerateMipmap( target );
		gl.generateMipmap = 0;
	}
}

void WGL_TexParameteri( GLenum target, GLenum pname, GLint v ) {
	switch ( pname ) {
	case GL_TEXTURE_WRAP_S:
	case GL_TEXTURE_WRAP_T:
		if ( v == OLD_CLAMP || v == OLD_CLAMP_TO_BORDER ) {
			v = GL_CLAMP_TO_EDGE;
		}
		if ( v != GL_CLAMP_TO_EDGE && v != GL_REPEAT ) {
			return;                             /* invalid in OpenGL too: it leaves the wrap mode alone */
		}
		break;
	case GL_TEXTURE_MIN_FILTER:
	case GL_TEXTURE_MAG_FILTER:
	case TEXTURE_MAX_ANISOTROPY:
		break;
	case OLD_GENERATE_MIPMAP:
		gl.generateMipmap = v;
		return;
	default:
		return;                                 /* the border colour: borders are edges here */
	}
	FlushForTexture();
	glTexParameteri( target, pname, v );
}

void WGL_TexParameterf( GLenum target, GLenum pname, float v ) { WGL_TexParameteri( target, pname, (GLint)v ); }
void WGL_TexParameterfv( GLenum target, GLenum pname, const float *v ) { WGL_TexParameterf( target, pname, v[0] ); }

/* WebGL reads RGBA only; screenshots ask for RGB, with rows packed without padding. */
void WGL_ReadPixels( GLint x, GLint y, GLsizei w, GLsizei h, GLenum format, GLenum type, void *pixels ) {
	unsigned char *rgba, *out = pixels;
	int i;

	Flush();
	if ( type != GL_UNSIGNED_BYTE || ( format != GL_RGB && format != GL_RGBA ) ) {
		return;                                 /* depth and stencil cannot be read (debug views only) */
	}
	if ( format == GL_RGBA ) {
		glReadPixels( x, y, w, h, format, type, pixels );
		return;
	}
	rgba = malloc( w * h * 4 );
	if ( !rgba ) {
		return;
	}
	glReadPixels( x, y, w, h, GL_RGBA, type, rgba );
	for ( i = 0; i < w * h; i++ ) {
		out[i * 3 + 0] = rgba[i * 4 + 0];
		out[i * 3 + 1] = rgba[i * 4 + 1];
		out[i * 3 + 2] = rgba[i * 4 + 2];
	}
	free( rgba );
}

/* ================================================================== vertex arrays */

static clientArray_t *ClientArray( GLenum array ) {
	switch ( array ) {
	case OLD_VERTEX_ARRAY: return &gl.position;
	case OLD_COLOR_ARRAY: return &gl.color;
	case OLD_TEXTURE_COORD_ARRAY: return &gl.texCoord[gl.clientUnit];
	default: return NULL;
	}
}

static void EnableArray( GLenum array, int on ) {
	clientArray_t *a = ClientArray( array );

	if ( a ) {
		a->enabled = on;
	}
}

static void SetPointer( clientArray_t *a, int size, GLenum type, int stride, const void *p ) {
	a->size = size;
	a->type = type;
	a->stride = stride ? stride : size * ( type == GL_UNSIGNED_BYTE ? 1 : (int)sizeof( float ) );
	a->pointer = p;
}

void WGL_EnableClientState( GLenum array ) { EnableArray( array, 1 ); }
void WGL_DisableClientState( GLenum array ) { EnableArray( array, 0 ); }
void WGL_VertexPointer( GLint size, GLenum type, GLsizei stride, const void *p ) { SetPointer( &gl.position, size, type, stride, p ); }
void WGL_ColorPointer( GLint size, GLenum type, GLsizei stride, const void *p ) { SetPointer( &gl.color, size, type, stride, p ); }
void WGL_TexCoordPointer( GLint size, GLenum type, GLsizei stride, const void *p ) { SetPointer( &gl.texCoord[gl.clientUnit], size, type, stride, p ); }

void WGL_LockArrays( GLint first, GLint count ) {
	gl.lockCount = first + count;
	gl.lockedOffset = -1;
	gl.lockedIndices = NULL;
}

void WGL_UnlockArrays( void ) {
	gl.lockCount = 0;
	gl.lockedOffset = -1;
	gl.lockedIndices = NULL;
}

static void ConstantAttribute( attribute_t *out, float x, float y, float z, float w ) {
	memset( out, 0, sizeof( *out ) );
	out->offset = -1;
	out->constant[0] = x;
	out->constant[1] = y;
	out->constant[2] = z;
	out->constant[3] = w;
}

/* Copy a client array into the staging buffer. Wide strides (drawVert_t) are packed on the way. */
static void CopyArray( attribute_t *out, const clientArray_t *a, int count ) {
	int element = a->size * ( a->type == GL_UNSIGNED_BYTE ? 1 : (int)sizeof( float ) );
	int stride = a->stride <= 16 ? a->stride : ( element + 3 ) & ~3;
	unsigned char *to;
	int i;

	memset( out, 0, sizeof( *out ) );
	out->size = a->size;
	out->type = a->type;
	out->stride = stride;
	out->offset = gl.vertices.size;
	to = Grow( &gl.vertices, count * stride );
	if ( stride == a->stride ) {
		memcpy( to, a->pointer, ( count - 1 ) * stride + element );
		return;
	}
	for ( i = 0; i < count; i++ ) {
		memcpy( to + i * stride, a->pointer + i * a->stride, element );
	}
}

static draw_t *RecordDraw( GLenum mode, int indexOffset, int indexCount ) {
	int index = gl.draws.size / sizeof( draw_t );
	int program = FindProgram( ProgramKey() );
	int uniforms = CurrentUniforms();
	draw_t *d = Grow( &gl.draws, sizeof( draw_t ) );

	d->program = program;
	d->uniforms = uniforms;
	d->mode = mode;
	d->indexOffset = indexOffset;
	d->indexCount = indexCount;
	RecordCommand( OP_DRAW, index, 0, 0, 0 );
	gl.counting.draws++;
	gl.counting.triangles += indexCount / 3;
	return d;
}

/* Every triangle as three lines, for glPolygonMode( GL_LINE ). */
static int CopyIndicesAsLines( const unsigned int *from, int count ) {
	int offset = gl.indices.size, i;
	unsigned short *to = Grow( &gl.indices, count * 2 * sizeof( *to ) );

	for ( i = 0; i + 2 < count; i += 3, to += 6 ) {
		to[0] = to[5] = from[i];
		to[1] = to[2] = from[i + 1];
		to[3] = to[4] = from[i + 2];
	}
	return offset;
}

/* The renderer's glIndex_t is unsigned int, and its batches stay far below 65536 vertices. */
void WGL_DrawElements( GLenum mode, GLsizei count, GLenum type, const void *indices ) {
	const unsigned int *from = indices;
	int numVertexes = gl.lockCount, indexOffset, i;
	draw_t *d;

	if ( count <= 0 || !gl.position.enabled || !gl.position.pointer ) {
		return;
	}
	if ( type != GL_UNSIGNED_INT ) {
		fprintf( stderr, "WebGL: glDrawElements needs unsigned int indices\n" );
		return;
	}
	if ( !numVertexes ) {
		for ( i = 0; i < count; i++ ) {
			if ( (int)from[i] >= numVertexes ) {
				numVertexes = from[i] + 1;
			}
		}
	}
	if ( numVertexes > MAX_INDEXED_VERTICES ) {
		fprintf( stderr, "WebGL: a batch of %d vertices is too large\n", numVertexes );
		return;
	}

	if ( gl.polygonLines && mode == GL_TRIANGLES ) {
		indexOffset = CopyIndicesAsLines( from, count );
		mode = GL_LINES;
		count = count / 3 * 6;
	} else if ( gl.lockCount && gl.lockedIndices == indices && gl.lockedIndexCount == count ) {
		indexOffset = gl.lockedIndexOffset;
	} else {
		unsigned short *to;

		indexOffset = gl.indices.size;
		to = Grow( &gl.indices, count * sizeof( *to ) );
		for ( i = 0; i < count; i++ ) {
			to[i] = from[i];
		}
		gl.lockedIndices = gl.lockCount ? indices : NULL;
		gl.lockedIndexCount = count;
		gl.lockedIndexOffset = indexOffset;
	}

	d = RecordDraw( mode, indexOffset, count );

	if ( gl.lockCount && gl.lockedOffset >= 0 && gl.lockedPointer == gl.position.pointer ) {
		attribute_t *a = &d->attribute[ATTR_POSITION];

		memset( a, 0, sizeof( *a ) );
		a->size = gl.position.size;
		a->type = gl.position.type;
		a->stride = gl.position.stride <= 16 ? gl.position.stride : ( gl.position.size * (int)sizeof( float ) );
		a->offset = gl.lockedOffset;
	} else {
		CopyArray( &d->attribute[ATTR_POSITION], &gl.position, numVertexes );
		if ( gl.lockCount ) {
			gl.lockedOffset = d->attribute[ATTR_POSITION].offset;
			gl.lockedPointer = gl.position.pointer;
		}
	}
	if ( gl.color.enabled && gl.color.pointer ) {
		CopyArray( &d->attribute[ATTR_COLOR], &gl.color, numVertexes );
	} else {
		ConstantAttribute( &d->attribute[ATTR_COLOR], gl.currentColor[0], gl.currentColor[1], gl.currentColor[2], gl.currentColor[3] );
	}
	for ( i = 0; i < NUM_UNITS; i++ ) {
		attribute_t *a = &d->attribute[ATTR_TEXCOORD0 + i];

		if ( gl.textureOn[i] && gl.texCoord[i].enabled && gl.texCoord[i].pointer ) {
			CopyArray( a, &gl.texCoord[i], numVertexes );
		} else {
			ConstantAttribute( a, gl.currentTexCoord[i][0], gl.currentTexCoord[i][1], 0, 1 );
		}
	}
}

/* ================================================================== glBegin .. glEnd */

typedef struct {
	float position[3];
	unsigned char color[4];
	float texCoord[NUM_UNITS][2];
} immediateVertex_t;

static unsigned char ColorByte( float f ) { return f <= 0 ? 0 : f >= 1 ? 255 : (unsigned char)( f * 255 + 0.5f ); }

void WGL_Color4f( float r, float g, float b, float a ) {
	gl.currentColor[0] = r;
	gl.currentColor[1] = g;
	gl.currentColor[2] = b;
	gl.currentColor[3] = a;
}

void WGL_Color3f( float r, float g, float b ) { WGL_Color4f( r, g, b, 1 ); }
void WGL_Color3fv( const float *c ) { WGL_Color4f( c[0], c[1], c[2], 1 ); }
void WGL_Color4fv( const float *c ) { WGL_Color4f( c[0], c[1], c[2], c[3] ); }
void WGL_Color4ubv( const GLubyte *c ) { WGL_Color4f( c[0] / 255.0f, c[1] / 255.0f, c[2] / 255.0f, c[3] / 255.0f ); }

void WGL_MultiTexCoord2f( GLenum texture, float s, float t ) {
	int unit = ( texture - GL_TEXTURE0 ) % NUM_UNITS;

	gl.currentTexCoord[unit][0] = s;
	gl.currentTexCoord[unit][1] = t;
}

void WGL_TexCoord2f( float s, float t ) { WGL_MultiTexCoord2f( GL_TEXTURE0, s, t ); }
void WGL_TexCoord2fv( const float *v ) { WGL_TexCoord2f( v[0], v[1] ); }

void WGL_Begin( GLenum mode ) {
	gl.immediateMode = mode;
	gl.immediateStart = gl.vertices.size;
	gl.immediateCount = 0;
}

void WGL_Vertex3f( float x, float y, float z ) {
	immediateVertex_t *v;
	int i;

	if ( gl.immediateCount == MAX_INDEXED_VERTICES ) {
		return;
	}
	v = Grow( &gl.vertices, sizeof( *v ) );
	gl.immediateCount++;
	v->position[0] = x;
	v->position[1] = y;
	v->position[2] = z;
	for ( i = 0; i < 4; i++ ) {
		v->color[i] = ColorByte( gl.currentColor[i] );
	}
	memcpy( v->texCoord, gl.currentTexCoord, sizeof( v->texCoord ) );
}

void WGL_Vertex3fv( const float *v ) { WGL_Vertex3f( v[0], v[1], v[2] ); }
void WGL_Vertex2f( float x, float y ) { WGL_Vertex3f( x, y, 0 ); }

static void ImmediateAttribute( attribute_t *out, int size, GLenum type, int within ) {
	memset( out, 0, sizeof( *out ) );
	out->offset = gl.immediateStart + within;
	out->size = size;
	out->type = type;
	out->stride = sizeof( immediateVertex_t );
}

void WGL_End( void ) {
	int count = gl.immediateCount, offset = gl.indices.size, i;
	GLenum mode = gl.immediateMode;
	unsigned short *to;
	draw_t *d;

	if ( !count ) {
		return;
	}
	if ( mode == OLD_QUADS ) {
		int quads = count / 4;

		to = Grow( &gl.indices, quads * 6 * sizeof( *to ) );
		for ( i = 0; i < quads; i++, to += 6 ) {
			to[0] = to[3] = i * 4;
			to[1] = i * 4 + 1;
			to[2] = to[4] = i * 4 + 2;
			to[5] = i * 4 + 3;
		}
		mode = GL_TRIANGLES;
		count = quads * 6;
	} else {
		to = Grow( &gl.indices, count * sizeof( *to ) );
		for ( i = 0; i < count; i++ ) {
			to[i] = i;
		}
		if ( mode == OLD_POLYGON ) {
			mode = GL_TRIANGLE_FAN;
		} else if ( mode == OLD_QUAD_STRIP ) {
			mode = GL_TRIANGLE_STRIP;
		}
	}
	gl.immediateCount = 0;
	if ( !count ) {
		return;
	}
	d = RecordDraw( mode, offset, count );
	ImmediateAttribute( &d->attribute[ATTR_POSITION], 3, GL_FLOAT, offsetof( immediateVertex_t, position ) );
	ImmediateAttribute( &d->attribute[ATTR_COLOR], 4, GL_UNSIGNED_BYTE, offsetof( immediateVertex_t, color ) );
	ImmediateAttribute( &d->attribute[ATTR_TEXCOORD0], 2, GL_FLOAT, offsetof( immediateVertex_t, texCoord[0] ) );
	ImmediateAttribute( &d->attribute[ATTR_TEXCOORD1], 2, GL_FLOAT, offsetof( immediateVertex_t, texCoord[1] ) );
}

/* ================================================================== not available in the browser */

void WGL_CallList( GLuint list ) { (void)list; }
void WGL_CallLists( GLsizei n, GLenum type, const void *lists ) { (void)n; (void)type; (void)lists; }
void WGL_ListBase( GLuint base ) { (void)base; }
void WGL_PushAttrib( GLbitfield mask ) { (void)mask; }
void WGL_PopAttrib( void ) {}
void WGL_RasterPos3fv( const float *v ) { (void)v; }

/* Only r_primitives 1 uses it; web_glimp.c offers compiled vertex arrays, which select glDrawElements. */
void WGL_ArrayElement( GLint i ) {
	static int told;

	(void)i;
	if ( !told ) {
		told = 1;
		fprintf( stderr, "WebGL: r_primitives 1 is not supported, use 0 or 2\n" );
	}
}

/* ================================================================== life cycle */

/* Start from the state a new context has. The context must be current. */
void WGL_Init( void ) {
	int i;

	WGL_Shutdown();
	for ( i = 0; i < 2; i++ ) {
		Identity( gl.matrix[i] );
	}
	for ( i = 0; i < 8; i++ ) {
		gl.capability[i] = -1;
	}
	for ( i = 0; i < NUM_ATTRIBUTES; i++ ) {
		gl.realAttribute[i].offset = -1;
	}
	gl.realProgram = -1;
	gl.lockedOffset = -1;
	gl.uniformsDirty = 1;
	gl.fog[1] = 1;
	gl.currentColor[0] = gl.currentColor[1] = gl.currentColor[2] = gl.currentColor[3] = 1;
	gl.position.size = 4;
	gl.color.size = 4;
	glGenBuffers( 1, &gl.vertexBuffer );
	glGenBuffers( 1, &gl.indexBuffer );
	glBindBuffer( GL_ARRAY_BUFFER, gl.vertexBuffer );
	glBindBuffer( GL_ELEMENT_ARRAY_BUFFER, gl.indexBuffer );
	glActiveTexture( GL_TEXTURE0 );
	glPixelStorei( GL_PACK_ALIGNMENT, 1 );
}

void WGL_Shutdown( void ) {
	int i;

	/* The context lives on after a renderer restart, so leave nothing bound or enabled in it. */
	if ( gl.vertexBuffer ) {
		glUseProgram( 0 );
		for ( i = 0; i < NUM_ATTRIBUTES; i++ ) {
			glDisableVertexAttribArray( i );
		}
		for ( i = 0; i < NUM_UNITS; i++ ) {
			glActiveTexture( GL_TEXTURE0 + i );
			glBindTexture( GL_TEXTURE_2D, 0 );
		}
		glBindBuffer( GL_ARRAY_BUFFER, 0 );
		glBindBuffer( GL_ELEMENT_ARRAY_BUFFER, 0 );
	}
	for ( i = 0; i < gl.numPrograms; i++ ) {
		glDeleteProgram( gl.program[i].name );
	}
	if ( gl.vertexBuffer ) {
		glDeleteBuffers( 1, &gl.vertexBuffer );
		glDeleteBuffers( 1, &gl.indexBuffer );
	}
	free( gl.commands.data );
	free( gl.draws.data );
	free( gl.uniforms.data );
	free( gl.vertices.data );
	free( gl.indices.data );
	memset( &gl, 0, sizeof( gl ) );
}

void WGL_EndFrame( void ) {
	Flush();
	gl.finished = gl.counting;
	memset( &gl.counting, 0, sizeof( gl.counting ) );
}

const webGLStats_t *WGL_Stats( void ) { return &gl.finished; }
