using ML.Core.Extensions;
using ML.Core.Interfaces;
using ML.Core.Models;

namespace ML.Core.Services;

/// <inheritdoc />
public class Scanner : IScanner
{
    /// <inheritdoc />
    public IEnumerable<VideoFile> FindVideos(string path)
    {
        if (!Directory.Exists(path))
        {
            return Array.Empty<VideoFile>();
        }

        var files = GetVideoFilesCollection(path);
        return files;
    }

    private static IEnumerable<VideoFile> GetVideoFilesCollection(string path)
    {
        var fileInfoCollection = GetAllFilesInPath(path);
        var result = FilterVideoFiles(fileInfoCollection);
        return result;
    }

    private static IEnumerable<FileInfo> GetAllFilesInPath(string path)
    {
        var directoryInfo = new DirectoryInfo(path);
        var result = directoryInfo.GetFiles("*", SearchOption.AllDirectories);
        return result;
    }

    private static IEnumerable<VideoFile> FilterVideoFiles(IEnumerable<FileInfo> collection)
    {
        var result = collection
            .FilterByVideoExt()
            .AsFileListItem();

        return result;
    }
}