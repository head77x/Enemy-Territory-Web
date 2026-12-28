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
 * web_local.h -- shared by the files of the browser platform layer
 */

#ifndef WEB_LOCAL_H
#define WEB_LOCAL_H

/* web_main.c */
void Sys_QueEvent( int time, sysEventType_t type, int value, int value2, int ptrLength, void *ptr );

/* web_net.c */
qboolean Sys_GetPacket( netadr_t *net_from, msg_t *net_message );

/* web_module.c */
void *Web_OpenModule( const char *path );

#endif /* WEB_LOCAL_H */
