using ML.Core.Models;

namespace ML.Core.Extensions;

/// <summary>
/// Extensions for <see cref="FileInfo"/>
/// </summary>
public static class FileInfoExtension
{
    /// <summary>
    /// Convert <see cref="FileInfo"/> to <see cref="VideoFile"/>
    /// </summary>
    /// <param name="fileInfo"></param>
    /// <returns></returns>
    public static VideoFile ToVideoFile(this FileInfo fileInfo)
    {
        return new VideoFile(fileInfo.FullName)
        {
            Extension = fileInfo.Extension,
            FileName = fileInfo.Name,
            Path = fileInfo.DirectoryName,
            Size = fileInfo.Length,
        };
    }

    /// <summary>
    /// Leave only files with available video extensions in <see cref="FileInfo"/> collection
    /// </summary>
    /// <param name="fileInfos"></param>
    /// <returns></returns>
    public static IEnumerable<FileInfo> FilterByVideoExt(this IEnumerable<FileInfo> fileInfos)
    {
        var result = fileInfos
            .Where(fileInfo => ProjectTools.AvailableExtensions
                .Contains(fileInfo.Extension));
        return result;
    }

    /// <summary>
    /// Convert <see cref="FileInfo"/> collection to <see cref="VideoFile"/> collection
    /// </summary>
    /// <param name="fileInfos"></param>
    /// <returns></returns>
    public static IEnumerable<VideoFile> AsFileListItem(this IEnumerable<FileInfo> fileInfos)
    {
        return fileInfos.Select(fileInfo => fileInfo.ToVideoFile());
    }
}